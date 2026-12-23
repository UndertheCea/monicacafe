// "Saved" confirmation state (#556). Loadable by `node --test`.

/** Whether the "Saved" note stays after a field changes from `before` to `after`: any real edit clears it. */
export function savedAfterEdit(saved: boolean, before: string | boolean, after: string | boolean): boolean {
  return before === after ? saved : false;
}

/**
 * After a request succeeds (#894, #895): a box that still holds exactly what was sent takes `next` (emptied, closed,
 * or the server's cleaned copy); a box typed into while the request was in flight keeps the newer text.
 */
export function settledAfterSend<T>(current: string, sent: string, next: T): T | string {
  return current === sent ? next : current;
}
