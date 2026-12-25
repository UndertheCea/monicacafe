"use client";

import { useCallback, useRef } from "react";
import { fetchNextPage, mergeLoaded } from "@/lib/loadMore";

type Page<T> = { total: number; nodes: T[] };

/**
 * "Load more" that stays right when rows are removed while a page loads (#338).
 * Call `removed(id)` after a row's removal succeeded; `fetchMore(shown)` fetches
 * the page after the `shown` rows (retrying if a removal overtook it, and
 * skipping full pages of rows already shown, #931), and `merge(current, page)`
 * appends it to the list as it is now.
 */
export function useLoadMore<T extends { id: string }>(
  fetchPage: (offset: number) => Promise<Page<T>>,
  pageSize: number,
) {
  const removals = useRef(0);
  const removedIds = useRef(new Set<string>());

  const removed = useCallback((id: string) => {
    removals.current += 1;
    removedIds.current.add(id);
  }, []);

  const fetchMore = useCallback(
    (shown: readonly T[]): Promise<Page<T>> =>
      fetchNextPage({
        shown,
        pageSize,
        fetch: fetchPage,
        rows: (page: Page<T>) => page.nodes,
        removals: () => removals.current,
        removed: removedIds.current,
      }),
    [fetchPage, pageSize],
  );

  const merge = useCallback(
    (current: Page<T>, page: Page<T>) => mergeLoaded(current, page, removedIds.current),
    [],
  );

  return { removed, fetchMore, merge };
}
