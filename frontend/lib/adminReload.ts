// Reloading an admin list after a moderation action (#856): refetch as many rows
// as are shown, so a row reached with "Load more" stays where it was.
// Pure, no imports, so `npm test` can load it.

/** The most rows one list request returns (backend/graph/helpers.go maxPageSize). */
export const ADMIN_MAX_LIMIT = 100;

/**
 * The requests that reload a list showing `loaded` rows: at least one page of
 * `pageSize`, split into chunks no larger than the API's limit.
 */
export function reloadChunks(loaded: number, pageSize: number, max = ADMIN_MAX_LIMIT): { offset: number; limit: number }[] {
  const want = Math.max(pageSize, loaded);
  const chunks = [];
  for (let offset = 0; offset < want; offset += max) chunks.push({ offset, limit: Math.min(max, want - offset) });
  return chunks;
}
