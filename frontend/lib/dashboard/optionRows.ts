// Option rows of the new-coffee form (#642): stable keys, and where focus goes after Remove / Add.
// Pure, so `npm test` can load it.

/** Rows keyed by a counter instead of their index, so removing one does not re-label the others. */
export function removeAt<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, i) => i !== index);
}

/** `n` fresh keys counting up from `next`. */
export function freshKeys(next: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => next + i);
}

/**
 * After removing the row at `removed` (from a list of `before` rows): the index, in the list that remains, of the
 * row to focus: the one that took its place, else the one before it; null when none is left (focus "Add option").
 */
export function focusIndexAfterRemoval(before: number, removed: number): number | null {
  const left = before - 1;
  if (left <= 0) return null;
  return Math.min(Math.max(removed, 0), left - 1);
}
