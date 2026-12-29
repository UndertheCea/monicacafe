"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { CREATE_IMAGE_UPLOAD, type ImageKind } from "@/lib/dashboard/queries";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, MAX_SOURCE_BYTES, imageFileProblem, percent, uploadErrorKey } from "@/lib/dashboard/upload";
import { makeMid, makeThumbnail, shrinkImage, stripImage, stripMid, stripThumbnail } from "./shrinkImage";
import { derivativeUpload } from "@/lib/thumb";
import { toApiError } from "@/lib/graphql";
import { dashWriteError } from "@/lib/dashboard/writeError";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import { Button } from "@/components/ui";

/** PUT a file to a presigned URL, reporting progress (fetch can't report upload progress). */
function putFile(up: { uploadUrl: string; headers: { name: string; value: string }[] }, file: Blob, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", up.uploadUrl);
    for (const h of up.headers) xhr.setRequestHeader(h.name, h.value);
    xhr.upload.onprogress = (e) => onProgress(percent(e.loaded, e.lengthComputable ? e.total : file.size));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("upload network error"));
    xhr.send(file);
  });
}

const MB = 1024 * 1024;

/**
 * Choose an image → check type/size → shrink a large photo (#212) → check the
 * result fits → get a presigned URL for that file → PUT with progress
 * → hand the public URL to `onUploaded` (which saves it). Used for the shop
 * logo / banner and the coffee gallery.
 */
export function ImageUploader({
  kind,
  targetId,
  locale,
  label,
  disabled,
  onBusyChange,
  onPick,
  onUploaded,
}: {
  kind: ImageKind;
  targetId: string;
  locale: Locale;
  label: string;
  disabled?: boolean;
  /** Called with true from the moment a file is chosen until `onUploaded` has settled (#388). */
  onBusyChange?: (busy: boolean) => void;
  /** A file was chosen: the parent clears its "uploaded" announcement (#1034). */
  onPick?: () => void;
  onUploaded: (publicUrl: string) => Promise<void>;
}) {
  const { request } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  // One phase from file choice to the end of onUploaded; the button stays busy throughout (#388, #510).
  const [phase, setPhase] = useState<"idle" | "preparing" | "uploading">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<{ key: MessageKey; vars?: Record<string, number> } | null>(null);
  const busy = phase !== "idle";
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  // Unmounted mid-upload (the 8th photo fills the gallery, which then hides the uploader): the effect above never
  // reports the end, so say it here, or the parent stays locked until a reload (#520).
  const busyChange = useRef(onBusyChange);
  useEffect(() => {
    busyChange.current = onBusyChange;
  }, [onBusyChange]);
  useEffect(() => () => busyChange.current?.(false), []);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0];
    e.target.value = ""; // allow choosing the same file again
    if (!chosen) return;
    onPick?.();
    const problem = imageFileProblem(chosen, MAX_SOURCE_BYTES);
    if (problem === "type") return setError({ key: "img.error.type" });
    if (problem) return setError({ key: "img.error.size", vars: { mb: MAX_SOURCE_BYTES / MB } });
    setError(null);
    setPhase("preparing");
    setProgress(0);
    let step: "sign" | "put" | "save" = "sign";
    try {
      const shrunk = await shrinkImage(chosen);
      // Drop EXIF / XMP / GPS from whatever bytes will be uploaded, original or re-encoded (#285).
      const file = await stripImage(shrunk);
      if (!file) return setError({ key: "img.error.metadata" });
      // The API takes at most MAX_IMAGE_BYTES; a large file that couldn't shrink enough stops here.
      if (imageFileProblem(file)) return setError({ key: "img.error.tooBig", vars: { mb: MAX_IMAGE_BYTES / MB } });
      // A 640 px copy stored beside the original, for cards and lists (#235); none if the browser can't make one.
      // A 1280 px copy for 2x / 3x phones, only for photos wider than that (#698). WebP, or JPEG on Safari (#725).
      const { thumb, mid, input: derived } = derivativeUpload(
        await stripThumbnail(await makeThumbnail(file)),
        await stripMid(await makeMid(file)),
      );
      setPhase("uploading");
      // Signed for the file actually sent: its type and size may differ from the chosen one.
      const r = await request(CREATE_IMAGE_UPLOAD, {
        input: { kind, targetId, contentType: file.type.toLowerCase(), byteSize: file.size, ...derived },
      });
      step = "put";
      await putFile(r.createImageUpload, file, setProgress);
      const thumbUp = r.createImageUpload.thumbnail;
      // Best effort: without a thumbnail pages fall back to the original.
      if (thumb && thumbUp) await putFile(thumbUp, thumb, () => {}).catch(() => {});
      const midUp = r.createImageUpload.mid;
      // Best effort too: if this PUT fails the page's 1280w candidate 404s and <Picture> falls back to the original.
      if (mid && midUp) await putFile(midUp, mid, () => {}).catch(() => {});
      step = "save";
      await onUploaded(r.createImageUpload.publicUrl);
    } catch (err) {
      const e2 = toApiError(err);
      const blocked = step === "put" ? null : dashWriteError(e2.code, e2.retryAfter);
      if (blocked) setError(blocked);
      else setError({ key: step === "put" ? "img.error.upload" : uploadErrorKey(step, e2.code, kind) });
    } finally {
      setPhase("idle");
      setProgress(0);
    }
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        onChange={(e) => void onChange(e)}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
      />
      <Button
        type="button"
        pending={busy}
        disabled={disabled}
        onClick={() => input.current?.click()}
        variant="secondary"
      >
        {phase === "preparing" ? t(locale, "img.preparing") : busy ? t(locale, "img.uploading", { pct: progress }) : label}
      </Button>
      {phase === "uploading" && (
        <div
          role="progressbar"
          aria-label={t(locale, "img.progress")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-line forced-color-adjust-none"
        >
          <div className="h-full w-full origin-left bg-ink motion-safe:transition-transform" style={{ transform: `scaleX(${progress / 100})` }} />
        </div>
      )}
      <p className="mt-1 text-xs text-muted">{t(locale, "img.hint", { mb: MAX_SOURCE_BYTES / MB, px: MAX_IMAGE_SIDE })}</p>
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {t(locale, error.key, { mb: MAX_IMAGE_BYTES / MB, ...error.vars })}
        </p>
      )}
    </div>
  );
}
