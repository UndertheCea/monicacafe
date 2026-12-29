"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dashWriteError, type DashWriteError } from "@/lib/dashboard/writeError";
import { toApiError } from "@/lib/graphql";
import { useAuth } from "@/components/auth/AuthProvider";
import { UPDATE_SHOP, type EditableShop } from "@/lib/dashboard/queries";
import { pickFields, withFlag } from "@/lib/dashboard/editorState";
import { uploadDoneKey } from "@/lib/dashboard/upload";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import { ImageUploader } from "./ImageUploader";
import { Card, ConfirmButton, Picture, SectionTitle } from "@/components/ui";

type Field = "logoUrl" | "bannerUrl";

/** Logo + banner for the shop profile page. Each change is saved immediately. */
export function ShopImages({
  shop,
  locale,
  onSaved,
}: {
  shop: EditableShop;
  locale: Locale;
  onSaved: (s: Partial<EditableShop>) => void;
}) {
  const { request } = useAuth();
  const [error, setError] = useState<DashWriteError | null>(null);
  const [busy, setBusy] = useState(false);
  // Screen-reader announcement of a finished upload (#1034).
  const [uploaded, setUploaded] = useState<ReturnType<typeof uploadDoneKey> | null>(null);
  // Each slot's upload, from file choice to its save: Remove waits for it, or the two saves race and the last one wins (#681).
  const [uploading, setUploading] = useState<Partial<Record<Field, boolean>>>({});
  const logoBusy = useCallback((on: boolean) => setUploading((cur) => withFlag(cur, "logoUrl", on)), []);
  const bannerBusy = useCallback((on: boolean) => setUploading((cur) => withFlag(cur, "bannerUrl", on)), []);
  // Remove disappears with the image: once the save settles, focus moves to the slot's upload button (#488).
  const slots = useRef<Record<string, HTMLDivElement | null>>({});
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const field = refocus.current;
    if (!field || busy) return;
    refocus.current = null;
    const a = document.activeElement;
    if (!a || a === document.body || !a.isConnected) slots.current[field]?.querySelector<HTMLElement>("button:not([disabled])")?.focus();
  }, [busy]);

  async function save(field: "logoUrl" | "bannerUrl", url: string) {
    const r = await request(UPDATE_SHOP, { id: shop.id, input: { [field]: url } });
    onSaved(pickFields(r.updateShop, [field])); // only this image: a slower answer must not undo another save (#665)
  }

  async function remove(field: Field) {
    if (uploading[field]) return;
    setBusy(true);
    setError(null);
    setUploaded(null);
    try {
      await save(field, "");
      refocus.current = field;
    } catch (err) {
      const e = toApiError(err);
      setError(dashWriteError(e.code, e.retryAfter) ?? { key: "img.error.change" }); // nothing was uploaded (#869)
    } finally {
      setBusy(false);
    }
  }

  const slot = (field: "logoUrl" | "bannerUrl", kind: "SHOP_LOGO" | "SHOP_BANNER", title: MessageKey, alt: MessageKey) => {
    const url = shop[field];
    return (
      <div ref={(el) => void (slots.current[field] = el)} className="space-y-3">
        <h3 className="text-sm font-semibold text-ink">{t(locale, title)}</h3>
        <div
          className={`overflow-hidden bg-paper ring-1 ring-line ${
            field === "logoUrl" ? "h-24 w-24 rounded-box" : "aspect-[3/1] w-full rounded-box"
          }`}
        >
          {url ? (
            <Picture
              src={url}
              thumb
              width={field === "logoUrl" ? 96 : 640}
              height={field === "logoUrl" ? 96 : 213}
              alt={t(locale, alt, { name: shop.name })}
            />
          ) : (
            <span className="grid h-full w-full place-items-center text-xs text-muted">{t(locale, "img.none")}</span>
          )}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <ImageUploader
            kind={kind}
            targetId={shop.id}
            locale={locale}
            disabled={busy}
            onBusyChange={field === "logoUrl" ? logoBusy : bannerBusy}
            label={t(locale, url ? "img.replace" : "img.upload")}
            onPick={() => setUploaded(null)}
            onUploaded={async (u) => {
              await save(field, u);
              setError(null); // an old "couldn't save" goes once a save succeeds (#643)
              setUploaded(uploadDoneKey(kind));
            }}
          />
          {url && (
            <ConfirmButton
              question={t(locale, "img.removeConfirm")}
              confirmLabel={t(locale, "img.remove")}
              cancelLabel={t(locale, "confirm.cancel")}
              busy={busy || Boolean(uploading[field])}
              onConfirm={() => void remove(field)}
            >
              {t(locale, "img.remove")}
            </ConfirmButton>
          )}
        </div>
      </div>
    );
  };

  return (
    <Card as="section" className="space-y-6 p-6">
      <p role="status" className="sr-only">
        {uploaded && t(locale, uploaded)}
      </p>
      <SectionTitle>{t(locale, "img.shopTitle")}</SectionTitle>
      <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
        {slot("logoUrl", "SHOP_LOGO", "img.logo", "img.logoAlt")}
        {slot("bannerUrl", "SHOP_BANNER", "img.banner", "img.bannerAlt")}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t(locale, error.key, error.vars)}
        </p>
      )}
    </Card>
  );
}
