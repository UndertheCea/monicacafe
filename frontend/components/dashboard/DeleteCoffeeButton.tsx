"use client";

import { useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { deleteCoffeeError } from "@/lib/dashboard/deleteCoffee";
import type { DashWriteError } from "@/lib/dashboard/writeError";
import { DELETE_COFFEE } from "@/lib/dashboard/queries";
import { toApiError } from "@/lib/graphql";
import { t, type Locale } from "@/lib/i18n/core";
import { focusAfterRemoval } from "@/components/focusAfterRemoval";
import { FormError } from "./ui";
import { ConfirmButton } from "@/components/ui";

/** "Delete" for a draft coffee, with an inline confirm step. */
export function DeleteCoffeeButton({
  coffeeId,
  locale,
  onDeleted,
  onBusy,
}: {
  coffeeId: string;
  locale: Locale;
  onDeleted: () => void;
  /** Told while the delete is in flight, so the list can lock what would race it (#937). */
  onBusy?: (busy: boolean) => void;
}) {
  const { request } = useAuth();
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const [error, setError] = useState<DashWriteError | null>(null);

  async function remove() {
    setBusy(true);
    onBusy?.(true);
    setError(null);
    try {
      await request(DELETE_COFFEE, { id: coffeeId });
      focusAfterRemoval(wrap.current?.closest("[data-row]")); // the row goes: keep the seller's place (#488)
      onDeleted();
      onBusy?.(false);
    } catch (err) {
      onBusy?.(false);
      const e = toApiError(err);
      setError(deleteCoffeeError(e.code, e.field, e.retryAfter));
      setBusy(false);
    }
  }

  return (
    <span ref={wrap} className="inline-flex flex-col gap-1">
      <ConfirmButton
        question={t(locale, "dash.deleteConfirm")}
        confirmLabel={t(locale, busy ? "dash.deleting" : "dash.deleteYes")}
        cancelLabel={t(locale, "dash.cancel")}
        busy={busy}
        onConfirm={() => void remove()}
      >
        {t(locale, "dash.delete")}
      </ConfirmButton>
      {error && <FormError>{t(locale, error.key, error.vars)}</FormError>}
    </span>
  );
}
