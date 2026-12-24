"use client";

import { createContext, useContext, useId, useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { toApiError } from "@/lib/graphql";
import { t, type Locale, type MessageKey } from "@/lib/i18n/core";
import { MODERATION_REASON_MAX, adminError, isStaleRefusal, moderationReasonProblem } from "@/lib/moderation";

/** Reloads the admin lists; a prompt calls it when its action was refused because the row changed (#636). */
export const ReloadOnStale = createContext<() => void>(() => {});

export type ReasonError = { key: MessageKey; vars?: Record<string, number> };

/** A reason field with Confirm / Cancel, shown under the row being acted on. */
export function ReasonPrompt({
  locale,
  required,
  onConfirm,
  onCancel,
  onStale,
}: {
  locale: Locale;
  required: boolean;
  onConfirm: (reason: string) => Promise<void>;
  onCancel: () => void;
  /** The action was refused because the row changed; the reload may drop the row, and this prompt with it (#920). */
  onStale?: (message: ReasonError) => void;
}) {
  const id = useId();
  const reloadLists = useContext(ReloadOnStale);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReasonError | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = moderationReasonProblem(reason, required);
    if (problem) {
      return setError(
        problem === "required" ? { key: "admin.reasonRequired" } : { key: "admin.reasonTooLong", vars: { max: MODERATION_REASON_MAX } },
      );
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      const e2 = toApiError(err);
      const message = adminError(e2.code, e2.field, reason.trim(), e2.retryAfter);
      if (isStaleRefusal(e2.code, e2.field)) {
        reloadLists(); // show the row as it is now; the message stays
        onStale?.(message);
      }
      setError(message);
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex flex-wrap items-end gap-2 py-2"
      onKeyDown={(e) => {
        // Esc cancels like the Cancel button (#775); the caller returns focus to the opener.
        if (e.key === "Escape" && !busy) {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <Field
        id={id}
        label={t(locale, required ? "admin.reasonLabel" : "admin.noteLabel")}
        error={error ? t(locale, error.key, error.vars) : undefined}
        alertError // focus stays on Confirm; the error must be read out (#653)
        className="min-w-0 flex-1 basis-60"
      >
        {(p) => (
          <Input {...p} value={reason} onChange={(e) => (setReason(e.target.value), setError(null))} autoFocus />
        )}
      </Field>
      <Button type="submit" size="sm" pending={busy}>
        {t(locale, "admin.confirm")}
      </Button>
      <Button size="sm" variant="secondary" onClick={onCancel} disabled={busy}>
        {t(locale, "admin.cancel")}
      </Button>
    </form>
  );
}
