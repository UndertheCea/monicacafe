"use client";

import { useEffect, useRef, useState } from "react";
import { isGalleryConflict, photoChangeError, type DashWriteError } from "@/lib/dashboard/writeError";
import { toApiError } from "@/lib/graphql";
import { useAuth } from "@/components/auth/AuthProvider";
import { COFFEE_IMAGES, UPDATE_COFFEE, type EditableCoffee } from "@/lib/dashboard/queries";
import { MAX_COFFEE_IMAGES, appendImage, galleryLocked, moveItem, removeAt, uploadDoneKey } from "@/lib/dashboard/upload";
import { photoMoveStatus, type MoveStatus } from "@/lib/dashboard/moveStatus";
import { pickFields } from "@/lib/dashboard/editorState";
import { t, type Locale } from "@/lib/i18n/core";
import { focusAfterRemoval, focusIfLost, focusRowToggle } from "@/components/focusAfterRemoval";
import { ImageUploader } from "./ImageUploader";
import { Badge, Button, Card, ConfirmButton, Picture } from "@/components/ui";

/** Coffee photo gallery: add, remove and reorder (first = cover). Saved on every change. */
export function CoffeeGallery({
  coffee,
  locale,
  onSaved,
}: {
  coffee: EditableCoffee;
  locale: Locale;
  onSaved: (c: Pick<EditableCoffee, "imageUrls">) => void;
}) {
  const { request } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DashWriteError | null>(null);
  // Screen-reader announcement of a photo reorder (#710) or a finished upload (#1034): the uploader can't hold it,
  // the last allowed photo unmounts it.
  const [announced, setAnnounced] = useState<MoveStatus | { key: ReturnType<typeof uploadDoneKey>; vars?: undefined } | null>(null);
  const [uploading, setUploading] = useState(false);
  const urls = coffee.imageUrls;
  // The uploader's callback outlives the render that created it: read the newest list from here (#388).
  const latest = useRef(urls);
  useEffect(() => {
    latest.current = urls;
  }, [urls]);
  const locked = galleryLocked(busy, uploading, urls.length);
  const list = useRef<HTMLOListElement>(null);
  const rowOf = (src: string) =>
    Array.from(list.current?.children ?? []).find((r) => r.getAttribute("data-row") === src);

  // The last allowed photo takes the uploader (and the focused button) away: focus goes to the heading (#920).
  const heading = useRef<HTMLHeadingElement>(null);
  const count = useRef(urls.length);
  useEffect(() => {
    const filled = count.current < MAX_COFFEE_IMAGES && urls.length >= MAX_COFFEE_IMAGES;
    count.current = urls.length;
    if (filled) focusIfLost(heading.current);
  }, [urls.length]);

  // `base` is the list `next` was made from: if the stored gallery is no longer it (another tab or device changed
  // it), nothing is saved (#1098).
  async function save(next: string[], base: string[], row?: Element | null) {
    const r = await request(UPDATE_COFFEE, { id: coffee.id, input: { imageUrls: next, expectedImageUrls: base } });
    focusAfterRemoval(row); // a removed photo's <li> goes: keep the seller's place (#488)
    latest.current = r.updateCoffee.imageUrls;
    onSaved(pickFields(r.updateCoffee, ["imageUrls"])); // only the photos: the details form owns the rest (#665)
  }

  /** The stored gallery, shown in place of this tab's stale one (#1098). Null when it can't be read. */
  async function reload(): Promise<string[] | null> {
    try {
      const r = await request(COFFEE_IMAGES, { id: coffee.id });
      if (!r.coffee) return null;
      latest.current = r.coffee.imageUrls;
      onSaved({ imageUrls: r.coffee.imageUrls });
      return r.coffee.imageUrls;
    } catch {
      return null;
    }
  }

  /** Adds an uploaded photo; if another tab changed the gallery, adds it to the stored list instead, once (#1098). */
  async function saveUpload(u: string) {
    const base = latest.current;
    try {
      await save(appendImage(base, u), base);
    } catch (err) {
      const e = toApiError(err);
      const fresh = isGalleryConflict(e.code, e.field) ? await reload() : null;
      if (!fresh) throw err;
      await save(appendImage(fresh, u), fresh);
    }
  }

  async function change(next: string[], row?: Element | null): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await save(next, urls, row);
      return true;
    } catch (err) {
      const e = toApiError(err);
      if (isGalleryConflict(e.code, e.field)) await reload();
      setError(photoChangeError(e.code, e.retryAfter, e.field));
      return false;
    } finally {
      setBusy(false);
    }
  }

  // While saving, the arrows are aria-disabled, not disabled, so the one pressed keeps focus (#510). A photo moved to
  // the first or last place disables that arrow: focus goes to its other one.
  async function move(src: string, from: number, to: number) {
    if (locked) return;
    setAnnounced(null);
    const ok = await change(moveItem(urls, from, to));
    if (ok) setAnnounced(photoMoveStatus(to, urls.length)); // on failure the error alert speaks (#710)
    focusRowToggle(src, "[data-move]");
  }

  return (
    <Card as="section" aria-labelledby={`gallery-${coffee.id}`} className="p-4 sm:p-6">
      <h3 ref={heading} id={`gallery-${coffee.id}`} tabIndex={-1} className="font-bold text-ink">{t(locale, "img.galleryTitle")}</h3>
      <p role="status" className="sr-only">
        {announced && t(locale, announced.key, announced.vars)}
      </p>
      <p className="mt-1 text-sm text-muted">{t(locale, "img.galleryHint", { max: MAX_COFFEE_IMAGES })}</p>
      {urls.length > 0 && (
        <ol ref={list} className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {urls.map((src, i) => (
            <li key={src} data-row={src}>
              <div className="relative aspect-square overflow-hidden rounded-box bg-paper ring-1 ring-line">
                <Picture src={src} thumb width={320} height={320} alt={t(locale, "img.photoAlt", { name: coffee.name, n: i + 1 })} />
                {i === 0 && (
                  <Badge tone="solid" className="absolute left-2 top-2">
                    {t(locale, "img.cover")}
                  </Badge>
                )}
              </div>
              {/* Below the photo, not over it: the inline "remove this?" question needs the room. */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                <Button
                  type="button"
                  data-move
                  disabled={i === 0}
                  aria-disabled={locked || undefined}
                  onClick={() => void move(src, i, i - 1)}
                  aria-label={t(locale, "img.moveEarlier", { n: i + 1 })}
                  variant="secondary"
                  size="sm"
                >
                  ←
                </Button>
                <span data-row-action>
                <ConfirmButton
                  question={t(locale, "img.removeConfirm")}
                  confirmLabel={t(locale, "img.remove")}
                  cancelLabel={t(locale, "confirm.cancel")}
                  variant="secondary"
                  busy={locked}
                  onConfirm={() => void change(removeAt(urls, i), rowOf(src))}
                >
                  <span aria-hidden="true">{t(locale, "img.remove")}</span>
                  <span className="sr-only">{t(locale, "img.removeN", { n: i + 1 })}</span>
                </ConfirmButton>
                </span>
                <Button
                  type="button"
                  data-move
                  disabled={i === urls.length - 1}
                  aria-disabled={locked || undefined}
                  onClick={() => void move(src, i, i + 1)}
                  aria-label={t(locale, "img.moveLater", { n: i + 1 })}
                  variant="secondary"
                  size="sm"
                >
                  →
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4">
        {urls.length < MAX_COFFEE_IMAGES ? (
          <ImageUploader
            kind="COFFEE_PHOTO"
            targetId={coffee.id}
            locale={locale}
            disabled={busy}
            onBusyChange={setUploading}
            onPick={() => setAnnounced(null)}
            label={t(locale, "img.addPhoto")}
            onUploaded={async (u) => {
              await saveUpload(u);
              setError(null); // an old "couldn't save" goes once a save succeeds (#643)
              setAnnounced({ key: uploadDoneKey("COFFEE_PHOTO") });
            }}
          />
        ) : (
          <p className="text-sm text-muted">{t(locale, "img.galleryFull", { max: MAX_COFFEE_IMAGES })}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {t(locale, error.key, error.vars)}
        </p>
      )}
    </Card>
  );
}
