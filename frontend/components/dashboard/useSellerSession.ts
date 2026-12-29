"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import type { SessionUser } from "@/lib/auth/session";
import { mayLeave, sellerSessionView, shouldConfirmLeave, shouldConfirmTraverse } from "@/lib/dashboard/session";

/**
 * useAuth() for dashboard forms (#228): when the session ends while a form is
 * open, `view` is "locked" and `user` stays the last signed-in user, so the
 * form can stay mounted (typed values kept) under <SignInAgain>. After a
 * deliberate sign-out it is "login" instead (#1040).
 */
export function useSellerSession() {
  const auth = useAuth();
  const [lastUser, setLastUser] = useState<SessionUser | null>(null);
  // Adjusting state while rendering (React's documented pattern for derived state).
  if (auth.user && auth.user !== lastUser) setLastUser(auth.user);
  const view = sellerSessionView(auth.status, lastUser !== null, auth.signedOut);
  return { ...auth, view, user: auth.user ?? (view === "locked" ? lastUser : null) };
}

// Forms with unsaved changes on the page; one set of listeners serves them all.
const dirtyForms = new Set<symbol>();
let messageText = "";

function onBeforeUnload(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = ""; // older browsers need it to show the prompt
}

function onClickCapture(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0) return;
  const a = (e.target as Element | null)?.closest?.("a[href]");
  if (!(a instanceof HTMLAnchorElement)) return;
  const leave = shouldConfirmLeave(a.href, window.location.href, {
    modified: e.metaKey || e.ctrlKey || e.shiftKey || e.altKey,
    target: a.getAttribute("target"),
    download: a.hasAttribute("download"),
  });
  if (leave && !window.confirm(messageText)) {
    e.preventDefault();
    e.stopPropagation(); // keeps next/link from navigating
  }
}

// The slice of the Navigation API's navigate event the Back / Forward guard
// reads (#1023); TypeScript's DOM types may not carry `navigation` yet.
interface TraverseEvent extends Event {
  navigationType: string;
  cancelable: boolean;
  hashChange: boolean;
  destination: { url: string };
}
type NavigationLike = EventTarget;

function navigationApi(): NavigationLike | null {
  return (window as unknown as { navigation?: NavigationLike }).navigation ?? null;
}

function onNavigate(event: Event) {
  const e = event as TraverseEvent;
  const ask = shouldConfirmTraverse(
    dirtyForms.size,
    { navigationType: e.navigationType, cancelable: e.cancelable, hashChange: e.hashChange, destination: e.destination?.url ?? "" },
    window.location.href,
  );
  if (ask && !window.confirm(messageText)) e.preventDefault();
}

/**
 * The link guard's question for code that navigates with router.push (#1019):
 * false when a form is dirty and the user chooses to stay.
 */
export function confirmLeave(href: string): boolean {
  return mayLeave(dirtyForms.size, href, window.location.href, () => window.confirm(messageText));
}

/**
 * Asks before leaving a form with unsaved changes (#228): the browser's own
 * prompt on reload / close, and a confirm() on in-app links (dashboard, header
 * drawer), and on Back / Forward where the browser has the Navigation API
 * (#1023; elsewhere those still leave unasked). router.push isn't
 * intercepted: the form's own submit relies on that, and other callers that
 * leave the page use confirmLeave().
 */
export function useUnsavedChanges(dirty: boolean, message: string) {
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol("form");
    messageText = message;
    if (dirtyForms.size === 0) {
      window.addEventListener("beforeunload", onBeforeUnload);
      document.addEventListener("click", onClickCapture, true);
      navigationApi()?.addEventListener("navigate", onNavigate);
    }
    dirtyForms.add(id);
    return () => {
      dirtyForms.delete(id);
      if (dirtyForms.size === 0) {
        window.removeEventListener("beforeunload", onBeforeUnload);
        document.removeEventListener("click", onClickCapture, true);
        navigationApi()?.removeEventListener("navigate", onNavigate);
      }
    };
  }, [dirty, message]);
}
