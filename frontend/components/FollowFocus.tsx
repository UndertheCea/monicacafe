"use client";

import type { MouseEvent, ReactNode } from "react";
import { followStep, isPlainClick } from "@/lib/chipFocus";

const WAIT_MS = 15_000;
let stopWatching = () => {};

/**
 * Following some links removes them, and focus with them: a filter chip (#918), "Clear filters" or "Back
 * to first page" on an empty list, the filter form's Reset (#974). Watches the page until the link is gone,
 * then focuses `target()`. Stops when the visitor moves focus elsewhere, or after 15 s. Module level: the
 * component that started it may be gone by then.
 */
export function followLink(link: Element, target: () => HTMLElement | null | undefined): void {
  stopWatching();
  const step = () => {
    const a = document.activeElement;
    const next = followStep({
      linkConnected: link.isConnected,
      focusLost: !a || a === document.body || !a.isConnected,
      focusOnLink: a === link,
    });
    if (next === "wait") return;
    stop();
    if (next === "move") target()?.focus();
  };
  const observer = new MutationObserver(() => requestAnimationFrame(step));
  const timer = window.setTimeout(() => stop(), WAIT_MS);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timer);
  }
  stopWatching = stop;
  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Where focus goes once a followed link is gone: inside an open modal drawer (the filter drawer's Reset)
 * its first control, since the page behind it is inert; else the list's results heading.
 */
export function resultsTarget(link: Element): () => HTMLElement | null {
  const dialog = link.closest("dialog");
  return () =>
    dialog?.open
      ? dialog.querySelector<HTMLElement>("button, a[href], input, select")
      : document.querySelector<HTMLElement>("[data-results-heading]");
}

/** The link a plain click inside `e.currentTarget` follows, or null. */
export function followedLink(e: MouseEvent<HTMLElement>): HTMLAnchorElement | null {
  if (!isPlainClick(e)) return null;
  return (e.target as Element).closest("a[href]");
}

/**
 * Wraps links that disappear once followed (#974). They stay plain links, so they work without JavaScript;
 * with it, focus moves to the results instead of falling to the page.
 */
export function KeepFocus({ className, children }: { className?: string; children: ReactNode }) {
  function onClick(e: MouseEvent<HTMLElement>) {
    const link = followedLink(e);
    if (link) followLink(link, resultsTarget(link));
  }
  return (
    <div className={className} onClick={onClick}>
      {children}
    </div>
  );
}
