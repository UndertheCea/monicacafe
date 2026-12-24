// Where focus goes after a filter chip is followed (#918). Pure, no imports, so `npm test` can load it.

/**
 * The chip to focus once the clicked one is gone: the one now at its index, else the last one. `count` is
 * the chips left; null means none, so focus goes to the results heading. "Clear all" sits after the chips,
 * so its index is the number of chips there were.
 */
export function chipFocusIndex(clicked: number, count: number): number | null {
  return count > 0 ? Math.max(0, Math.min(clicked, count - 1)) : null;
}
