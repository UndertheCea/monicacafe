/**
 * After a save succeeds (#617): the form shows the server's copy, but only for fields the seller did not touch while
 * the request was in flight. A field whose current value still equals what was sent takes the server value (trimmed
 * text, normalised notes); a field typed into meanwhile keeps the newer text. Arrays compare by value.
 */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  return Object.is(a, b);
}

export function mergeSavedDraft<T extends object>(current: T, sent: T, server: T): T {
  const out = { ...current };
  for (const k of Object.keys(server) as (keyof T)[]) {
    if (same(current[k], sent[k])) out[k] = server[k];
  }
  return out;
}
