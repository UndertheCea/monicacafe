"use client";

import type { MouseEvent, ReactNode } from "react";
import { followedLink, followLink } from "@/components/FollowFocus";
import { chipFocusIndex } from "@/lib/chipFocus";

/** The chips' <nav>. Its links stay plain links; with JavaScript, focus survives following one (#918). */
export function ChipNav({ label, children }: { label: string; children: ReactNode }) {
  function onClick(e: MouseEvent<HTMLElement>) {
    const link = followedLink(e);
    if (!link) return;
    const chips = Array.from(e.currentTarget.querySelectorAll("[data-chip]"));
    const at = chips.indexOf(link);
    const index = at < 0 ? chips.length : at;
    // The chip now in its place, else the results heading.
    followLink(link, () => {
      const left = document.querySelectorAll<HTMLElement>("[data-chip]");
      const i = chipFocusIndex(index, left.length);
      return i === null ? document.querySelector<HTMLElement>("[data-results-heading]") : left[i];
    });
  }
  return (
    <nav aria-label={label} onClick={onClick} className="mb-4">
      {children}
    </nav>
  );
}
