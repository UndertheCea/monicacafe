"use client";

import type { MouseEvent, ReactNode } from "react";
import { chipFocusIndex } from "@/lib/chipFocus";

const WAIT_MS = 15_000;
let stopWatching = () => {};

/**
 * Following a chip removes it, and focus with it (#918). Watches the page until the link is gone, then
 * focuses the chip now in its place, else the results heading (`data-results-heading`). Stops when the
 * visitor moves focus elsewhere, or after 15 s. Module level: the chips may all be gone by then.
 */
function followChip(link: Element, index: number): void {
  stopWatching();
  const step = () => {
    const a = document.activeElement;
    const lost = !a || a === document.body || !a.isConnected;
    if (link.isConnected) {
      if (!lost && a !== link) stop();
      return;
    }
    stop();
    if (!lost) return;
    const chips = document.querySelectorAll<HTMLElement>("[data-chip]");
    const i = chipFocusIndex(index, chips.length);
    (i === null ? document.querySelector<HTMLElement>("[data-results-heading]") : chips[i])?.focus();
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

/** The chips' <nav>. Its links stay plain links; with JavaScript, focus survives following one (#918). */
export function ChipNav({ label, children }: { label: string; children: ReactNode }) {
  function onClick(e: MouseEvent<HTMLElement>) {
    // A modified click opens a new tab: this page stays as it is.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest("a");
    if (!link) return;
    const chips = Array.from(e.currentTarget.querySelectorAll("[data-chip]"));
    const at = chips.indexOf(link);
    followChip(link, at < 0 ? chips.length : at);
  }
  return (
    <nav aria-label={label} onClick={onClick} className="mb-4">
      {children}
    </nav>
  );
}
