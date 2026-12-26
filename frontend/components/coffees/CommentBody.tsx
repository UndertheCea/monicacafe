"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UPDATE_COMMENT } from "@/lib/api";
import { COMMENT_MAX_CHARS, canEditComment, commentEditErrorKey, commentEditState, commentInputErrorKey, pickComment } from "@/lib/comments";
import { rateLimitMessage } from "@/lib/errors";
import { settledAfterSend } from "@/lib/savedStatus";
import { toApiError } from "@/lib/graphql";
import { t, type Locale } from "@/lib/i18n/core";
import { formatTaipeiDate } from "@/lib/utils";
import { useAuth } from "@/components/auth/AuthProvider";
import { focusIfLost } from "@/components/focusAfterRemoval";
import { isContactInfoError } from "@/lib/moderation";
import { Button, Field, Textarea, useFormErrors } from "@/components/ui";
import { FormSummary, fieldMessage } from "@/components/FormSummary";
import { pluralKey } from "@/lib/plural";

const ORDER = ["body"] as const;

type Edited = { id: string; body: string; editedAt: string | null };

/**
 * A comment's text with its "edited" marker, plus an inline editor for the
 * author while the coffee is published. The text is rendered as text only.
 */
export function CommentBody({
  comment,
  coffeePublished,
  locale,
  onEdited,
}: {
  comment: { id: string; body: string; editedAt: string | null; user: { id: string } };
  coffeePublished: boolean;
  locale: Locale;
  /** For client-held lists, which a refresh doesn't update. */
  onEdited?: (c: Edited) => void;
}) {
  const { user, request } = useAuth();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const fieldId = useId();
  // The last saved edit, shown until the props catch up (refresh / parent state).
  const [saved, setSaved] = useState<Edited | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fe = useFormErrors<"body">(`comment-edit-${fieldId}`, ORDER);
  // Save / Cancel unmount the editor with the focused button in it: focus goes
  // back to "Edit" (#508), and a save is announced in a region that stays mounted.
  const editRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const [announce, setAnnounce] = useState(false);
  useEffect(() => {
    if (!refocus.current || draft !== null) return;
    refocus.current = false;
    // Only if focus was lost: a visitor who moved on during the save keeps their place (#960).
    focusIfLost(editRef.current);
  }, [draft]);
  const endEdit = () => {
    refocus.current = true;
    setDraft(null);
  };

  const current = pickComment(comment, saved);
  const editable = canEditComment(user?.id, comment.user.id, coffeePublished);

  const editedMark = current.editedAt && (
    <span
      className="ml-2 text-xs text-muted"
      title={t(locale, "comments.editedAt", { date: formatTaipeiDate(current.editedAt) })}
    >
      ({t(locale, "comments.edited")})
    </span>
  );

  const status = (
    <span role="status" className="sr-only">
      {announce ? t(locale, "comments.updated") : ""}
    </span>
  );

  if (draft === null) {
    return (
      <>
      <div className="mt-1">
        <p className="whitespace-pre-line break-words text-ink">
          {current.body}
          {editedMark}
        </p>
        {editable && (
          <button
            ref={editRef}
            type="button"
            onClick={() => {
              setDraft(current.body);
              setAnnounce(false);
              fe.clear();
            }}
            className="-ml-2 mt-1 inline-flex min-h-11 items-center px-2 text-xs font-medium text-muted hover:text-ink hover:underline underline-offset-4"
          >
            {t(locale, "comments.edit")}
          </button>
        )}
      </div>
      {status}
      </>
    );
  }

  const st = commentEditState(draft, current.body);

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!st.canSave || busy || draft === null) return;
    setBusy(true);
    fe.clear();
    const sent = draft;
    try {
      const r = await request(UPDATE_COMMENT, { id: comment.id, body: sent.trim() });
      setSaved(r.updateComment);
      setAnnounce(true);
      // An editor typed into while saving stays open with the newer text (#894).
      refocus.current = true;
      setDraft((cur) => (cur === null ? null : settledAfterSend(cur, sent, null)));
      onEdited?.(r.updateComment);
      startTransition(() => router.refresh());
    } catch (err) {
      const e2 = toApiError(err);
      if (e2.code === "RATE_LIMITED") fe.fail({ fields: {}, form: rateLimitMessage(e2.retryAfter) });
      else if (isContactInfoError(e2.code)) fe.failField("body", { key: "contact.error" });
      else if (e2.code === "BAD_USER_INPUT") fe.failField("body", { key: commentInputErrorKey(draft), vars: { max: COMMENT_MAX_CHARS } });
      else fe.fail({ fields: {}, form: { key: commentEditErrorKey(e2.code), vars: { max: COMMENT_MAX_CHARS } } });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <form onSubmit={onSave} noValidate className="mt-2 space-y-1">
      <FormSummary formId={`comment-edit-${fieldId}`} locale={locale} errors={fe.errors} order={ORDER} />
      <Field
        id={fe.id("body")}
        label={<span className="sr-only">{t(locale, "comments.editLabel")}</span>}
        hint={t(locale, "contact.hint")}
        error={fieldMessage(locale, fe.errors, "body")}
      >
        {(p) => (
          <Textarea
            {...p}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              fe.clearField("body");
            }}
            rows={3}
            autoFocus
            aria-invalid={st.tooLong || p["aria-invalid"]}
            aria-describedby={`${fieldId}-count${p["aria-describedby"] ? ` ${p["aria-describedby"]}` : ""}`}
          />
        )}
      </Field>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span id={`${fieldId}-count`} className={st.tooLong ? "text-xs text-danger" : "text-xs text-muted"}>
          {st.tooLong
            ? t(locale, "comments.tooLong", { max: COMMENT_MAX_CHARS })
            : t(locale, pluralKey("comments.remaining", COMMENT_MAX_CHARS - st.len), { n: COMMENT_MAX_CHARS - st.len })}
        </span>
        <span className="flex gap-2">
          <Button
            type="button"
            onClick={() => {
                endEdit();
                fe.clear();
              }}
            variant="secondary"
            // A save in flight would still apply (and close a reopened draft) after Cancel (#867).
            disabled={busy}
          >
            {t(locale, "comments.cancel")}
          </Button>
          <Button
            type="submit"
            pending={busy}
            disabled={!st.canSave}
          >
            {busy ? t(locale, "comments.saving") : t(locale, "comments.save")}
          </Button>
        </span>
      </div>
    </form>
    {status}
    </>
  );
}
