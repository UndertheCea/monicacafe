"use client";

import { rowFocusTarget } from "@/lib/rowFocus";

// The DOM side of #405. Removable rows carry `data-row="<id>"` and put
// `data-row-action` on the element (a button, or a wrapper around one) that
// focus should land on. Call `focusAfterRemoval(row)` once the removal has
// succeeded but before the row leaves the DOM: when it is gone (now, after a
// re-render, or after a `router.refresh()`), focus moves to the next row's
// action, else the previous row's, else the heading that labels the section.

const ROW = "[data-row]";
const WAIT_MS = 10_000;

/** The first focusable control at or inside a row's `data-row-action`. */
function rowAction(row: Element): HTMLElement | null {
  const act = row.querySelector<HTMLElement>("[data-row-action]");
  if (!act) return null;
  if (act.matches("button, a[href]")) return act;
  return act.querySelector<HTMLElement>("button:not([disabled]), a[href]");
}

/** The heading that labels the row's section (`aria-labelledby`), made focusable. */
function sectionHeading(section: Element | null): HTMLElement | null {
  const id = section?.getAttribute("aria-labelledby");
  const h = id ? document.getElementById(id) : null;
  if (h && !h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
  return h;
}

/** Whether focus has been lost (it sits on the body) rather than moved on by the visitor. */
function focusLost(): boolean {
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected;
}

/**
 * After an action replaced the control that was used (#920): focus `el`, once the update that removed the control
 * has rendered (call it from an effect). A visitor who moved focus elsewhere keeps their place.
 */
export function focusIfLost(el: HTMLElement | null | undefined): void {
  if (el && focusLost()) el.focus();
}

export function focusAfterRemoval(row: Element | null | undefined): void {
  if (!row || typeof window === "undefined") return;
  const list = row.parentElement;
  const section = row.closest("section");
  const removedId = row.getAttribute("data-row") ?? "";
  const rows = list
    ? Array.from(list.querySelectorAll(`:scope > ${ROW}`)).map((r) => ({
        id: r.getAttribute("data-row") ?? "",
        hasAction: rowAction(r) !== null,
      }))
    : [];
  const target = rowFocusTarget(rows, removedId);

  const land = () => {
    if (!focusLost()) return;
    let el: HTMLElement | null = null;
    if (target.kind === "row" && list?.isConnected) {
      const r = Array.from(list.querySelectorAll(`:scope > ${ROW}`)).find((x) => x.getAttribute("data-row") === target.id);
      el = r ? rowAction(r) : null;
      if (el && (el as HTMLButtonElement).disabled) el = null;
    }
    (el ?? sectionHeading(section))?.focus();
  };

  if (!row.isConnected) return land();
  const observer = new MutationObserver(() => {
    if (row.isConnected) return;
    stop();
    // After the commit that dropped the row; disabled buttons are re-enabled in the same one.
    requestAnimationFrame(land);
  });
  const timer = window.setTimeout(() => stop(), WAIT_MS);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timer);
  }
  observer.observe(section ?? document.body, { childList: true, subtree: true });
}

/**
 * Puts focus on `find()` once focus has been lost, watching the page for `WAIT_MS / 5`: an update made after an
 * `await` commits whenever React gets to it, which can be after the next animation frame, and a focused button that
 * turns disabled lets go of focus only at the browser's next focus fix-up. Each change to the page tries again (on the
 * next frame and a moment later). `settled()` ends the watch early once the update is in and focus was never lost.
 */
function rescueFocus(find: () => HTMLElement | null, settled: () => boolean = () => false): void {
  if (typeof window === "undefined") return;
  let done = false;
  const attempt = () => {
    if (done) return;
    if (focusLost()) {
      const el = find();
      if (el) {
        el.focus();
        stop();
      }
    } else if (settled()) stop();
  };
  const soon = () => {
    requestAnimationFrame(attempt);
    window.setTimeout(attempt, 50);
  };
  const observer = new MutationObserver(soon);
  const timer = window.setTimeout(() => stop(), WAIT_MS / 5);
  function stop() {
    done = true;
    observer.disconnect();
    window.clearTimeout(timer);
  }
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  soon();
}

/**
 * After a row's control swapped for another (Unpublish -> Publish, #488) or a row moved so the arrow pressed is now
 * disabled (#510): once the update has settled, put focus on the row's `control` if focus was lost. A visitor who
 * moved on keeps their place.
 */
export function focusRowToggle(rowId: string, control = "[data-row-toggle]"): void {
  rescueFocus(() => findRow(rowId)?.querySelector<HTMLElement>(`${control}:not([disabled])`) ?? null);
}

function findRow(rowId: string): Element | undefined {
  return Array.from(document.querySelectorAll(ROW)).find((r) => r.getAttribute("data-row") === rowId);
}

/**
 * After a "load more" (#510): the button keeps focus while it works, but the last page removes it. Once the new rows
 * are on screen, if focus was lost, put it on the first newly loaded row (made focusable, not tabbable), so the
 * next Tab continues from the rows just added instead of the top of the page. `rowId` comes from `firstNewRow`.
 */
export function focusLoadedRow(rowId: string | null): void {
  if (!rowId) return;
  const row = () => {
    const r = findRow(rowId);
    return r instanceof HTMLElement ? r : null;
  };
  rescueFocus(
    () => {
      const r = row();
      if (r && !r.hasAttribute("tabindex")) r.setAttribute("tabindex", "-1");
      return r;
    },
    () => row() !== null,
  );
}
