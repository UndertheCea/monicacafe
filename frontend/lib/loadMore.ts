// "Load more" for offset-paged lists whose rows can be removed meanwhile (#338).
// Pure, no imports, so `npm test` can load it.
//
// The lists on /account (saved coffees, followed shops, my comments) and the
// dashboard's recent comments page by offset. A row removed while the next page
// is in flight shifts the server's list left by one: the page fetched from the
// old offset skips an item, and writing the page into the list captured before
// the fetch brings the removed row back. So the fetch offset subtracts the rows
// removed since the load started, a fetch that a removal overtook is retried,
// and the page is merged into the list as it is *now*, minus removed ids.

/** Times a load is retried when a removal finishes while its page is in flight. */
export const LOAD_MORE_RETRIES = 2;

/**
 * Offset to fetch the next page from: the rows shown when the load started,
 * less the rows removed since then (every removable row is a shown row).
 */
export function loadMoreOffset(shownAtStart: number, removalsAtStart: number, removalsNow: number): number {
  return Math.max(0, shownAtStart - Math.max(0, removalsNow - removalsAtStart));
}

/**
 * Whether to fetch again: a removal finished while this page was in flight, so
 * the page may have been read before the server's list shifted. Gives up after
 * `LOAD_MORE_RETRIES` retries (the merge below still keeps the list correct,
 * it may only miss one row until the next load).
 */
export function loadMoreStale(removalsBefore: number, removalsAfter: number, attempt: number): boolean {
  return removalsAfter !== removalsBefore && attempt < LOAD_MORE_RETRIES;
}

/** Extra pages one "load more" may fetch when a full page holds only rows already shown (#931). */
export const LOAD_MORE_SKIPS = 3;

/**
 * Whether a full page brought nothing to add (#931): a page's worth of new rows landed at the top meanwhile, so the
 * rows at this offset are ones already shown (or removed here). A short page is the end, never skipped.
 */
export function pageAddsNothing(
  shown: readonly { id: string }[],
  page: readonly { id: string }[],
  pageSize: number,
  removed: ReadonlySet<string> = new Set(),
): boolean {
  if (page.length === 0 || page.length < pageSize) return false;
  const seen = new Set(shown.map((r) => r.id));
  return page.every((r) => seen.has(r.id) || removed.has(r.id));
}

/**
 * Fetches the page after the `shown` rows: the offset allows for rows removed since the start (retrying if a
 * removal overtook the fetch, #338), and skips on past full pages that add nothing (#931), a bounded number of
 * times. Returns the last page fetched.
 */
export async function fetchNextPage<P>({
  shown,
  pageSize,
  fetch,
  rows,
  removals,
  removed,
}: {
  shown: readonly { id: string }[];
  pageSize: number;
  fetch: (offset: number) => Promise<P>;
  rows: (page: P) => readonly { id: string }[];
  /** Rows removed so far; read before and after each fetch. */
  removals: () => number;
  removed: ReadonlySet<string>;
}): Promise<P> {
  const start = removals();
  let skipped = 0;
  for (let attempt = 0, skips = 0; ; ) {
    const before = removals();
    const page = await fetch(loadMoreOffset(shown.length, start, before) + skipped);
    if (loadMoreStale(before, removals(), attempt)) {
      attempt++;
    } else if (skips < LOAD_MORE_SKIPS && pageAddsNothing(shown, rows(page), pageSize, removed)) {
      skips++;
      skipped += rows(page).length;
    } else {
      return page;
    }
  }
}

/**
 * The current list with a fetched page appended: ids already shown or removed
 * meanwhile are skipped, and the total is the page's (the server's newest)
 * less any removed row the page still contained.
 */
export function mergeLoaded<T extends { id: string }>(
  current: { total: number; nodes: T[] },
  page: { total: number; nodes: T[] },
  removed: ReadonlySet<string>,
): { total: number; nodes: T[] } {
  const seen = new Set(current.nodes.map((n) => n.id));
  const stale = page.nodes.filter((n) => removed.has(n.id)).length;
  const nodes = [...current.nodes, ...page.nodes.filter((n) => !seen.has(n.id) && !removed.has(n.id))];
  return { total: Math.max(nodes.length, page.total - stale), nodes };
}

/**
 * Whether removals emptied the rows on screen while the server still has more
 * (#404): the list should fetch the next page by itself instead of showing its
 * "nothing here yet" state. A short last page means the end, as in "load more".
 */
export function emptiedWithMore(shown: number, total: number, lastPageSize: number, pageSize: number): boolean {
  return shown === 0 && total > 0 && lastPageSize >= pageSize;
}

/**
 * A row removal applied to the list as the last removal left it, not as a render captured it (#967): overlapping
 * deletes each see the other's row in a stale copy, so neither would see the list emptied and none would refill.
 * Returns the rows left, and whether this removal must fetch the next page (none is in flight yet: `more` idle).
 */
export function removeRow<T extends { id: string }>(
  list: { page: { total: number; nodes: T[] }; lastPage: number; more: "idle" | "loading" | "error" },
  id: string,
  pageSize: number,
): { page: { total: number; nodes: T[] }; refill: boolean } {
  const nodes = list.page.nodes.filter((r) => r.id !== id);
  const page = { ...list.page, total: Math.max(0, list.page.total - (list.page.nodes.length - nodes.length)), nodes };
  const refill = list.more === "idle" && emptiedWithMore(nodes.length, page.total, list.lastPage, pageSize);
  return { page, refill };
}

/**
 * The first row a "load more" added (#510): the first id in the list after the load that wasn't shown before it,
 * or null when the page brought nothing new. Focus goes there when the button itself leaves (the last page).
 */
export function firstNewRow(before: readonly { id: string }[], after: readonly { id: string }[]): string | null {
  const seen = new Set(before.map((r) => r.id));
  return after.find((r) => !seen.has(r.id))?.id ?? null;
}
