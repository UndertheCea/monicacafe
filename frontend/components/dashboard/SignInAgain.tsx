"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { loginProblem } from "@/lib/auth/token";
import { signInFocusField, signInReturnTarget } from "@/lib/dashboard/sessionFocus";
import { authErrorMessage, type AuthErrorMessage } from "@/lib/errors";
import { toApiError } from "@/lib/graphql";
import { t, type Locale } from "@/lib/i18n/core";
import { FormError } from "./ui";
import { Button, Input } from "@/components/ui";
import { FIELD_LABEL } from "@/lib/ui";

type Props = { locale: Locale; email?: string | null };

/**
 * Keeps focus across a lost session (#919). The control that had it is disabled with the form, so focus
 * moves to the sign-in; once signed in again it goes back, else to the form's submit button. The form is
 * whatever shares the sign-in's parent element.
 */
function useSessionFocus(locked: boolean, email: string, marker: RefObject<HTMLElement | null>) {
  // The last control focused, tracked while unlocked: disabling may drop focus before an effect can look.
  const last = useRef<HTMLElement | null>(null);
  const before = useRef<HTMLElement | null>(null);
  const form = useRef<HTMLElement | null>(null);
  const wasLocked = useRef(false);

  useLayoutEffect(() => {
    if (locked) return;
    const onIn = (e: FocusEvent) => (last.current = e.target as HTMLElement);
    // Left for nowhere while still usable: the visitor's own doing, not the form locking.
    const onOut = (e: FocusEvent) => {
      if (!e.relatedTarget && !(e.target as Element).matches(":disabled")) last.current = null;
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, [locked]);

  useLayoutEffect(() => {
    const a = document.activeElement as HTMLElement | null;
    const lost = !a || a === document.body || !a.isConnected;
    if (locked) {
      if (wasLocked.current) return;
      wasLocked.current = true;
      form.current = marker.current?.parentElement ?? null;
      const had = lost ? last.current : a;
      before.current = had && form.current?.contains(had) && had.matches(":disabled") ? had : null;
      if (!before.current) return;
      form.current?.querySelector<HTMLElement>(`[data-signin=${signInFocusField(email)}]`)?.focus();
    } else if (wasLocked.current) {
      wasLocked.current = false;
      // Focus that moved somewhere else meanwhile stays there.
      if (!lost) return;
      const submits = Array.from(form.current?.querySelectorAll<HTMLElement>("button[type=submit]") ?? []);
      signInReturnTarget(before.current, submits)?.focus();
    }
  }, [locked, email, marker]);
}

/**
 * Inline sign-in shown above a dashboard form whose session ended (#228). The
 * form below stays mounted, so after signing in here (no navigation) every
 * typed value is still there and Save works. Not a <form>, because it can sit
 * next to the seller's form and must never submit it. Always rendered beside
 * the form, so it knows where focus was when `locked` turns on (#919).
 */
export function SignInAgain({ locked, ...props }: Props & { locked: boolean }) {
  // An empty, hidden marker: it finds the form while the panel is gone too.
  const marker = useRef<HTMLSpanElement>(null);
  useSessionFocus(locked, props.email ?? "", marker);
  return (
    <>
      <span ref={marker} hidden />
      {locked && <SignInPanel {...props} />}
    </>
  );
}

function SignInPanel({ locale, email: knownEmail }: Props) {
  const { login } = useAuth();
  const [email, setEmail] = useState(knownEmail ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // The Enter key bypasses the disabled button, and two presses can land
  // before a re-render: the ref makes the second one a no-op (#390).
  const inFlight = useRef(false);
  const [error, setError] = useState<AuthErrorMessage | null>(null);

  async function submit() {
    if (inFlight.current) return;
    const problem = loginProblem(email, password);
    if (problem) return setError({ key: problem });
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (err) {
      const e2 = toApiError(err);
      setError(authErrorMessage("login", e2.code, e2.field, e2.retryAfter));
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      role="alert"
      aria-labelledby="signin-again-title"
      className="space-y-3 rounded-box bg-white p-6 ring-2 ring-ink"
    >
      <h2 id="signin-again-title" className="font-bold text-ink">
        {t(locale, "dash.sessionLost")}
      </h2>
      <p className="text-sm text-muted">{t(locale, "dash.sessionLostHint")}</p>
      {error && <FormError>{t(locale, error.key, "vars" in error ? error.vars : undefined)}</FormError>}
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className={FIELD_LABEL}>
          {t(locale, "auth.email")}
          <Input
            type="email"
            data-signin="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1"
          />
        </label>
        <label className={FIELD_LABEL}>
          {t(locale, "auth.password")}
          <Input
            type="password"
            data-signin="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
            className="mt-1"
          />
        </label>
        <Button
          type="button"
          pending={busy}
          onClick={() => void submit()}
        >
          {t(locale, busy ? "auth.submitting" : "auth.submitLogin")}
        </Button>
      </div>
    </section>
  );
}
