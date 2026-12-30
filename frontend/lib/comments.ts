// Comment paging helpers (pure, only pure sibling imports, so `npm test` can load them).

import { textLength } from "./textInput.ts";

/**
 * What a failed comment delete means: NOT_FOUND is "already deleted" (another
 * tab or an admin got there first), so the row should go; RATE_LIMITED shows
 * the wait; CONFLICT means a report on it is open, so it stays until an admin
 * has looked (#630); anything else is a plain failure.
 */
export function deleteOutcome(code: string): "gone" | "rateLimited" | "reported" | "failed" {
  if (code === "NOT_FOUND") return "gone";
  if (code === "RATE_LIMITED") return "rateLimited";
  if (code === "CONFLICT") return "reported";
  return "failed";
}

/**
 * Which delete control a viewer gets on a comment (#421): the author deletes
 * their own after a confirm; an admin removing someone else's is a takedown and
 * gives a reason for the audit log; anyone else gets none.
 */
export function deleteControl(
  viewer: { id: string; role?: string | null } | null | undefined,
  authorId: string,
): "own" | "takedown" | "none" {
  if (!viewer) return "none";
  if (viewer.id === authorId) return "own";
  return viewer.role === "ADMIN" ? "takedown" : "none";
}

/**
 * The name shown for a comment's author. An empty name means the account was
 * deleted while the page was being built (the API's stand-in author, #771).
 */
export function commentAuthorName(user: { displayName: string }): { name: string } | { key: "comments.deletedAuthor" } {
  return user.displayName ? { name: user.displayName } : { key: "comments.deletedAuthor" };
}

/** Comments per page: the first page is server-rendered, "load more" fetches the next. */
export const COMMENTS_PAGE = 20;

/**
 * Appends a fetched page to the comments already shown, skipping ids that are
 * already there. Pages are offset-based, so a comment posted between two
 * fetches shifts the next page by one and would otherwise appear twice.
 */
export function appendComments<T extends { id: string }>(shown: T[], page: T[]): T[] {
  const seen = new Set(shown.map((c) => c.id));
  return [...shown, ...page.filter((c) => !seen.has(c.id))];
}

/**
 * Whether a "load more" button makes sense: fewer shown than the total, and
 * the last page wasn't short (a short page means the end, even if the count
 * was stale).
 */
export function hasMoreComments(shown: number, total: number, lastPageSize: number, pageSize = COMMENTS_PAGE): boolean {
  return shown < total && lastPageSize >= pageSize;
}

/**
 * The size of the last page on screen: the server-rendered first page until the
 * visitor has fetched one (`fetched` null), then the size of that fetch. The
 * first page can change under a mounted list (a refresh after posting), so it
 * is read every render, not captured once (#403).
 */
export function lastPageSize(fetched: number | null, firstLength: number): number {
  return fetched ?? firstLength;
}

/**
 * The page size to remember after a fetch that asked for `asked` rows (#668). Restoring the comments on screen asks
 * for exactly as many as were shown, often fewer than a page; a full answer to that smaller ask says nothing about
 * the end, so it counts as a full page and "load more" stays. Only a short answer means the list is done.
 */
export function fetchedPageSize(got: number, asked: number, pageSize = COMMENTS_PAGE): number {
  return got >= asked ? pageSize : got;
}

/** Comments per page in the dashboard's "Recent comments" and /account's "My comments". */
export const COMMENT_LIST_PAGE = 10;

/** A coffee as a cross-coffee comment list sees it; `shop.suspended` is true only for its owner and admins. */
export type ListedCoffee = { id: string; isPublished: boolean; shop?: { suspended: boolean } | null };

/**
 * Whether anyone can see the coffee: published and its shop not suspended (the API's `Coffee.Public()`).
 * The API still hands a suspended shop's coffees to their owner and admins, with `isPublished` true (#866).
 */
export function coffeeIsPublic(coffee: ListedCoffee | null | undefined): boolean {
  return !!coffee && coffee.isPublished && !coffee.shop?.suspended;
}

/**
 * Where a comment in a cross-coffee list links: the public page for a
 * public coffee, the dashboard preview for a draft or a suspended shop's coffee
 * (only its owner and admins get one back from the API, and both may preview it),
 * nowhere when the API hid the coffee (null).
 */
export function commentCoffeeHref(coffee: ListedCoffee | null | undefined): string | null {
  if (!coffee) return null;
  const id = encodeURIComponent(coffee.id);
  return coffeeIsPublic(coffee) ? `/coffees/${id}` : `/dashboard/coffees/${id}/preview`;
}

/** A comment list after deleting one row: the row goes and the total drops (only if it was there). */
export function withoutComment<T extends { id: string }>(page: { total: number; nodes: T[] }, id: string) {
  const nodes = page.nodes.filter((c) => c.id !== id);
  const removed = page.nodes.length - nodes.length;
  return { total: Math.max(0, page.total - removed), nodes };
}

/** Max comment length in characters (runes), as the API counts it. */
export const COMMENT_MAX_CHARS = 500;

/** Rune count of the trimmed, NFC-composed text, matching the backend's validation. */
export function commentLength(body: string): number {
  return textLength(body);
}

/**
 * Whether the viewer may edit a comment: only its author (admins may delete,
 * not rewrite), and only while the coffee is published (the API refuses
 * otherwise).
 */
export function canEditComment(viewerId: string | null | undefined, authorId: string, coffeePublished: boolean): boolean {
  return !!viewerId && viewerId === authorId && coffeePublished;
}

/** State of an edit box: length, too long, unchanged from the saved text, and whether Save is allowed. */
export function commentEditState(draft: string, saved: string, max = COMMENT_MAX_CHARS) {
  const len = commentLength(draft);
  const tooLong = len > max;
  const unchanged = draft.trim() === saved.trim();
  return { len, tooLong, unchanged, canSave: len > 0 && !tooLong && !unchanged };
}

/**
 * Message key for a comment the API refused as BAD_USER_INPUT (#328): "too
 * long" only when it is; otherwise the text holds characters the API refuses
 * (control or invisible formatting ones, e.g. a zero-width space pasted from
 * a chat app), which the length can't explain.
 */
export function commentInputErrorKey(body: string, max = COMMENT_MAX_CHARS): "comments.tooLong" | "comments.badChars" {
  return commentLength(body) > max ? "comments.tooLong" : "comments.badChars";
}

/**
 * Message key for a failed addComment not handled by its own branch (rate limit, contact details, bad input):
 * NOT_FOUND means the coffee was unpublished or taken down meanwhile, so "try again" can't help (#706).
 */
export function commentPostErrorKey(code: string): "comments.postGone" | "comments.error" {
  return code === "NOT_FOUND" ? "comments.postGone" : "comments.error";
}

/**
 * Message key for a failed updateComment (RATE_LIMITED is handled by the caller with its wait time).
 * CONFLICT: a report on the comment is open, so its text stays until an admin has looked (#660).
 */
export function commentEditErrorKey(
  code: string,
): "comments.tooLong" | "comments.editGone" | "comments.editReported" | "comments.editError" {
  if (code === "BAD_USER_INPUT") return "comments.tooLong";
  if (code === "NOT_FOUND") return "comments.editGone";
  if (code === "CONFLICT") return "comments.editReported";
  return "comments.editError";
}

/** A comment list with one row's text replaced by the saved edit (other rows and the total unchanged). */
export function withEditedComment<T extends { id: string; body: string; editedAt: string | null }>(
  page: { total: number; nodes: T[] },
  edited: { id: string; body: string; editedAt: string | null },
) {
  return {
    total: page.total,
    nodes: page.nodes.map((c) => (c.id === edited.id ? { ...c, body: edited.body, editedAt: edited.editedAt } : c)),
  };
}

/**
 * The comment to show: the viewer's own saved edit while it is at least as new
 * as the props (same id, `editedAt` not older; null is oldest), otherwise the
 * props, so a later change that reaches the list wins over a stale local copy.
 */
export function pickComment<T extends { id: string; editedAt: string | null }>(props: T, local: T | null): T {
  if (!local || local.id !== props.id) return props;
  const l = local.editedAt === null ? -Infinity : Date.parse(local.editedAt);
  const p = props.editedAt === null ? -Infinity : Date.parse(props.editedAt);
  return l >= p ? local : props;
}

/**
 * The badge next to a comment's author: the roaster's own replies are marked
 * so buyers can tell them from other buyers. null for everyone else.
 */
export function commentAuthorBadge(c: { fromShop?: boolean | null }): "comments.fromShop" | null {
  return c.fromShop === true ? "comments.fromShop" : null;
}

const LOADED_STATE_KEY = "moniLoadedComments";

/**
 * How many comments of a coffee were on screen, kept in `history.state` so Back
 * restores "load more". `state` is whatever `history.state` holds (Next keeps its
 * own keys there; `withLoadedComments` preserves them).
 */
export function loadedComments(state: unknown, coffeeId: string): number {
  if (typeof state !== "object" || state === null) return 0;
  const map = (state as Record<string, unknown>)[LOADED_STATE_KEY];
  if (typeof map !== "object" || map === null) return 0;
  const n = (map as Record<string, unknown>)[coffeeId];
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

/** `state` with the shown count for one coffee set; every other key is kept. */
export function withLoadedComments(state: unknown, coffeeId: string, shown: number): Record<string, unknown> {
  const base = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
  const prev = typeof base[LOADED_STATE_KEY] === "object" && base[LOADED_STATE_KEY] !== null ? (base[LOADED_STATE_KEY] as object) : {};
  return { ...base, [LOADED_STATE_KEY]: { ...prev, [coffeeId]: shown } };
}

/**
 * Whether a refreshed first page left a gap before the pages fetched below it
 * (#475): comments are newest first, so a new one at the top pushes the first
 * page's last row out of it, and that row was never fetched as "more". True
 * when the new first page holds an id that was on neither list while pages
 * are loaded; a deletion only pulls an already-fetched row up, so no gap.
 */
export function firstPageShifted(
  prevFirst: readonly { id: string }[],
  nextFirst: readonly { id: string }[],
  extra: readonly { id: string }[],
): boolean {
  if (extra.length === 0) return false;
  const known = new Set([...prevFirst, ...extra].map((c) => c.id));
  return nextFirst.some((c) => !known.has(c.id));
}

/** A fetched page without the comments deleted on this page meanwhile (#670). */
export function withoutRemoved<T extends { id: string }>(page: readonly T[], removed: ReadonlySet<string>): T[] {
  return page.filter((c) => !removed.has(c.id));
}
