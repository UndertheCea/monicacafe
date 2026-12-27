// Where focus goes after a filter chip (#918) or another link that disappears once followed (#974). Pure, no imports, so `npm test` can load it.

/**
 * The chip to focus once the clicked one is gone: the one now at its index, else the last one. `count` is
 * the chips left; null means none, so focus goes to the results heading. "Clear all" sits after the chips,
 * so its index is the number of chips there were.
 */
export function chipFocusIndex(clicked: number, count: number): number | null {
  return count > 0 ? Math.max(0, Math.min(clicked, count - 1)) : null;
}

/**
 * One check while a followed link is watched (#974): "wait" while it's still on the page and focused (or
 * focus is lost), "stop" once the visitor moved focus elsewhere or the link went without taking focus with
 * it, "move" once it went and took focus with it.
 */
export function followStep(s: { linkConnected: boolean; focusLost: boolean; focusOnLink: boolean }): "wait" | "stop" | "move" {
  if (s.linkConnected) return s.focusLost || s.focusOnLink ? "wait" : "stop";
  return s.focusLost ? "move" : "stop";
}

/** A plain left click: modified ones open a new tab or window, and this page stays as it is. */
export function isPlainClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
