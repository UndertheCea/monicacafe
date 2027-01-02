// Moderation helpers (#225): reporting comments and shops, the "no contact
// details" rule and the /admin screen. Pure, only pure sibling imports, so `npm test`
// can load this file directly.

import { coffeeIsPublic } from "./comments.ts";
import { rateLimitMessage, type RateLimitMessage } from "./errors.ts";
import { hasInvisibleChars, textLength as runes } from "./textInput.ts";

/** The backend's error code for text with a phone number, email, link or LINE / IG / FB ID. */
export const CONTACT_INFO_CODE = "CONTACT_INFO_NOT_ALLOWED";

/** Whether an API error is the "no contact details" refusal (for comments and descriptions). */
export function isContactInfoError(code: string | undefined): boolean {
  return code === CONTACT_INFO_CODE;
}

export const REPORT_REASONS = ["SPAM", "CONTACT_INFO", "OFFENSIVE", "MISLEADING", "OTHER"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportTargetType = "COMMENT" | "SHOP" | "COFFEE";
export type ReportStatus = "OPEN" | "ACTIONED" | "DISMISSED";
export type ReportResolution = "DISMISS" | "ACTIONED" | "REMOVE";

/** Characters (runes) allowed in a report's note and an admin's reason, as the API counts them. */
export const REPORT_NOTE_MAX = 500;
export const MODERATION_REASON_MAX = 500;

/**
 * How many rows an admin search found, for the section's live region (#1027): only once a search was
 * submitted (key > 0) and its rows are in, so opening /admin doesn't read out every section's count.
 */
export function searchResultCount(searchKey: number, total: number | undefined): number | null {
  return searchKey > 0 && total !== undefined ? total : null;
}

/** Whether a report can be sent: a known reason and a note within the limit. */
export function canSubmitReport(reason: string | null, note: string): boolean {
  return !!reason && (REPORT_REASONS as readonly string[]).includes(reason) && !reportNoteTooLong(note);
}

/**
 * Whether a report note is over the limit, counted as the API counts it (trimmed, NFC-composed):
 * the drawer's error and the Send button agree on a pasted decomposed note (#1083).
 */
export function reportNoteTooLong(note: string): boolean {
  return runes(note) > REPORT_NOTE_MAX;
}

/**
 * Message key for a failed report (RATE_LIMITED is handled by the caller with its wait time). `field` / `note`:
 * the API's field and the note sent, so a note refused for invisible characters says so (#501). Line breaks
 * are allowed in a note.
 */
export function reportErrorKey(
  code: string,
  field?: string,
  note?: string,
): "report.error.signIn" | "report.error.gone" | "report.error.generic" | "form.error.badChars" {
  if (code === "UNAUTHENTICATED") return "report.error.signIn";
  if (code === "NOT_FOUND") return "report.error.gone";
  if (code === "BAD_USER_INPUT" && field === "note" && note !== undefined && hasInvisibleChars(note.replace(/\r?\n|\u2028|\u2029/g, " "))) {
    return "form.error.badChars";
  }
  return "report.error.generic";
}

/**
 * Whether a report's failure is still shown: only if the drawer it was sent from hasn't closed since (#956).
 * `sentIn` is the drawer's opening when the report was sent, `now` its opening when the answer arrives; each
 * close starts a new one, so an error landing after ×, Esc or the backdrop isn't waiting in the next opening.
 */
export function reportFailureShown(sentIn: number, now: number): boolean {
  return sentIn === now;
}

/** Who may see the report action: signed in, and not the comment's author or the shop's owner. */
export function canReport(viewer: { id: string; shopId?: string | null } | null, target: { authorId?: string; shopId?: string }): boolean {
  if (!viewer) return false;
  if (target.authorId && target.authorId === viewer.id) return false;
  if (target.shopId && viewer.shopId && target.shopId === viewer.shopId) return false;
  return true;
}

/**
 * What a ReportButton renders: the action, or, when the session ended while its drawer was open (a 401), the
 * drawer still, asking to sign in again with the note kept (#1033).
 */
export function reportView(
  viewer: { id: string; shopId?: string | null } | null,
  target: { authorId?: string; shopId?: string },
  open: boolean,
): "action" | "signIn" | "hidden" {
  if (canReport(viewer, target)) return "action";
  return !viewer && open ? "signIn" : "hidden";
}

/** The /admin screen is for admins only (the API checks again on every call). */
export function isAdminViewer(user: { role: string } | null | undefined): boolean {
  return user?.role === "ADMIN";
}

/**
 * An admin's reason for suspending, unsuspending or taking something down:
 * required, at most 500 characters. null when it is fine.
 */
export function moderationReasonProblem(reason: string, required = true): "required" | "tooLong" | null {
  const n = runes(reason);
  if (required && n === 0) return "required";
  if (n > MODERATION_REASON_MAX) return "tooLong";
  return null;
}

/**
 * Message key for a failed admin action. `field` / `reason`: the API's field and the reason sent, so a reason
 * refused for invisible characters says so instead of "this changed, reload" (#501).
 */
export function adminErrorKey(
  code: string,
  field?: string,
  reason?: string,
):
  | "admin.error.forbidden"
  | "admin.error.targetAdmin"
  | "admin.error.state"
  | "admin.error.gone"
  | "admin.error.generic"
  | "form.error.badChars" {
  // The account to suspend is an admin (granted after the list loaded): about the target, not the viewer (#804).
  if (code === "FORBIDDEN" && field === "role") return "admin.error.targetAdmin";
  if (code === "FORBIDDEN" || code === "UNAUTHENTICATED") return "admin.error.forbidden";
  if (code === "BAD_USER_INPUT" && field === "reason" && reason !== undefined && hasInvisibleChars(reason)) {
    return "form.error.badChars";
  }
  if (code === "BAD_USER_INPUT") return "admin.error.state";
  if (code === "NOT_FOUND") return "admin.error.gone";
  return "admin.error.generic";
}

/**
 * Whether a refused moderation action means the row is out of date (#636): another admin acted
 * first (NOT_FOUND, or a BAD_USER_INPUT about the row's state rather than the `reason` field), so the
 * lists should reload; so does an account that became an admin (FORBIDDEN field `role`, #804), whose row then
 * shows the role and no actions. A refused reason, rate limit or permission error leaves the rows as they are.
 */
export function isStaleRefusal(code: string, field?: string): boolean {
  return code === "NOT_FOUND" || (code === "BAD_USER_INPUT" && field !== "reason") || (code === "FORBIDDEN" && field === "role");
}

/**
 * Whether the row whose action was refused as stale is no longer on screen, taking its prompt and message with it
 * (#920): the reloaded list lacks it, or the reload failed. `rows` is null while the list is in its error state.
 */
export function staleRowGone(refusedId: string, rows: readonly { id: string }[] | null): boolean {
  return rows === null || !rows.some((r) => r.id === refusedId);
}

/** Message for a failed admin action, with the wait when the admin acted too often (#533). */
export function adminError(
  code: string,
  field?: string,
  reason?: string,
  retryAfter?: number,
): RateLimitMessage | { key: ReturnType<typeof adminErrorKey>; vars?: undefined } {
  if (code === "RATE_LIMITED") return rateLimitMessage(retryAfter);
  return { key: adminErrorKey(code, field, reason) };
}

/** The fields of a report the admin list needs to link to its target. */
export interface ReportTargetLinks {
  targetType: ReportTargetType;
  comment: { coffee: HiddenCoffeeLink | null } | null;
  shop: { slug: string; suspended: boolean } | null;
  coffee: HiddenCoffeeLink | null;
}

/** A coffee as a report row sees it: an admin gets hidden ones too (#1070, #1072). */
export interface HiddenCoffeeLink {
  id: string;
  isPublished: boolean;
  shop: { suspended: boolean };
}

/**
 * Where the admin can look at a reported thing; null when it has been deleted. The public pages fetch without
 * the admin's token, so a coffee that isn't public (unpublished, taken down, suspended shop) opens in the
 * dashboard preview instead, and a suspended shop, which no page shows, gets no link (#1070).
 */
export function reportTargetHref(r: ReportTargetLinks): string | null {
  switch (r.targetType) {
    case "COMMENT":
      return r.comment?.coffee ? coffeeHref(r.comment.coffee) : null;
    case "COFFEE":
      return r.coffee ? coffeeHref(r.coffee) : null;
    case "SHOP":
      return r.shop ? shopPageHref(r.shop) : null;
  }
  return null;
}

/** A shop's public page for the admin; null once suspended, when that page is a 404 to everyone (#1071). */
export function shopPageHref(shop: { slug: string; suspended: boolean }): string | null {
  return shop.suspended ? null : `/shops/${encodeURIComponent(shop.slug)}`;
}

/** A coffee's public page, or its preview when it has none (unpublished, taken down, suspended shop). */
function coffeeHref(c: HiddenCoffeeLink): string {
  return coffeeIsPublic(c) ? `/coffees/${encodeURIComponent(c.id)}` : coffeePreviewHref(c.id);
}

/** Where an admin sees a coffee that has no public page (a draft, taken down or in a suspended shop). */
export function coffeePreviewHref(id: string): string {
  return `/dashboard/coffees/${encodeURIComponent(id)}/preview`;
}

/** Characters (code points) of a comment quoted in a report button's accessible name. */
export const ADMIN_NAME_MAX = 40;

/**
 * What a report is about, for the accessible names of its buttons (#1009): the start of the comment, or the shop's
 * or coffee's name. null when the target has been deleted.
 */
export function adminTargetName(r: {
  comment: { body: string } | null;
  shop: { name: string } | null;
  coffee: { name: string } | null;
}): string | null {
  if (r.comment) {
    const chars = [...r.comment.body.replace(/\s+/g, " ").trim()];
    if (chars.length <= ADMIN_NAME_MAX) return chars.join("") || null;
    return `${chars.slice(0, ADMIN_NAME_MAX).join("").trimEnd()}…`;
  }
  return r.shop?.name ?? r.coffee?.name ?? null;
}

/**
 * The open-report list after one is resolved: the API closes every open
 * report on the same target, so all their rows go. The total drops by
 * `closed` (resolveReport's closedCount, which includes reports on pages not
 * loaded yet, #336), or by as many rows as were shown when it isn't known.
 */
export function withoutTarget<T extends { targetType: string; targetId: string }>(
  page: { total: number; nodes: T[] },
  target: { targetType: string; targetId: string },
  closed?: number | null,
) {
  const nodes = page.nodes.filter((r) => !(r.targetType === target.targetType && r.targetId === target.targetId));
  const shown = page.nodes.length - nodes.length;
  const drop = typeof closed === "number" && closed >= shown ? closed : shown;
  return { total: Math.max(0, page.total - drop), nodes };
}

/** Appends a fetched page to the rows already shown, skipping ids already there (offset paging can shift). */
export function appendRows<T extends { id: string }>(shown: T[], page: T[]): T[] {
  const seen = new Set(shown.map((r) => r.id));
  return [...shown, ...page.filter((r) => !seen.has(r.id))];
}

/**
 * The list after a "load more" page arrives. A page fetched before the list was reloaded (a new search or tab,
 * `gen` older than `currentGen`) is dropped, so it can't mix unfiltered rows and total into the new list (#366).
 */
export function mergeAdminPage<T extends { id: string }, C extends { state: string }>(
  current: C,
  page: { total: number; nodes: T[] },
  gen: number,
  currentGen: number,
): C | { state: "ready"; total: number; nodes: T[] } {
  if (gen !== currentGen || current.state !== "ready") return current;
  const nodes = (current as unknown as { nodes: T[] }).nodes;
  return { state: "ready", total: page.total, nodes: appendRows(nodes, page.nodes) };
}

/**
 * The next reload version of the audit log (#370). Each successful moderation action bumps it; the list hook
 * re-runs its first-page effect, which also advances the generation so an older load-more page is dropped.
 */
export function nextReloadVersion(version: number): number {
  return version + 1;
}

/**
 * The reload key of a searchable admin list: it changes when the search is
 * re-submitted (`searchKey`) or after any moderation action (`version`), so the
 * list refetches its first page in either case.
 */
export function adminListKey(searchKey: number, version: number): string {
  return `${searchKey}:${version}`;
}

/** A list with one row replaced by the API's updated copy (a suspended user or shop). */
export function withUpdatedRow<T extends { id: string }>(page: { total: number; nodes: T[] }, row: T) {
  return { total: page.total, nodes: page.nodes.map((n) => (n.id === row.id ? { ...n, ...row } : n)) };
}

/** The page without the row that left the list (e.g. a restored coffee, #497); the total drops only if it was shown. */
export function withoutRow<T extends { id: string }>(page: { total: number; nodes: T[] }, id: string) {
  const nodes = page.nodes.filter((n) => n.id !== id);
  return { total: Math.max(0, page.total - (page.nodes.length - nodes.length)), nodes };
}

/** Audit-log actions the backend records (graph/schema.graphqls AuditAction). */
export const AUDIT_ACTIONS = [
  "SUSPEND_USER",
  "UNSUSPEND_USER",
  "SUSPEND_SHOP",
  "UNSUSPEND_SHOP",
  "UNPUBLISH_COFFEE",
  "RESTORE_COFFEE",
  "DELETE_COMMENT",
  "DELETE_ACCOUNT",
  "CHANGE_PASSWORD",
  "GRANT_ADMIN",
  "REVOKE_ADMIN",
  "DISMISS_REPORT",
  "ACTION_REPORT",
  "ADMIN_EDIT",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Message key for an audit action; null for one this build doesn't know (shown as sent). */
export function auditActionKey(action: string): `admin.audit.${AuditAction}` | null {
  const a = AUDIT_ACTIONS.find((x) => x === action);
  return a ? `admin.audit.${a}` : null;
}

/** The seller mutations an admin's edit of someone else's shop is recorded under (backend shopWrite, #632). */
const ADMIN_EDIT_MUTATIONS = [
  "updateShop",
  "reorderShopCoffees",
  "createCoffee",
  "updateCoffee",
  "publishCoffee",
  "unpublishCoffee",
  "deleteCoffee",
  "duplicateCoffee",
  "createImageUpload",
  "addVariant",
  "updateVariant",
  "deleteVariant",
] as const;

/** What the backend puts before the admin's reason when a shop is suspended with its owner (store/moderation.go). */
const OWNER_SUSPENDED_PREFIX = "owner suspended: ";

/**
 * Message for a reason the server wrote itself (#1101): the mutation name on an admin edit, or the "owner
 * suspended" note on a shop. null for anything else, which is shown as stored.
 */
export function auditReasonMessage(
  action: string,
  reason: string,
):
  | { key: `admin.editReason.${(typeof ADMIN_EDIT_MUTATIONS)[number]}`; vars?: undefined }
  | { key: "admin.reason.ownerSuspended"; vars: { reason: string } }
  | null {
  if (action === "ADMIN_EDIT") {
    const name = ADMIN_EDIT_MUTATIONS.find((x) => x === reason);
    return name ? { key: `admin.editReason.${name}` } : null;
  }
  if (action === "SUSPEND_SHOP" && reason.startsWith(OWNER_SUSPENDED_PREFIX)) {
    return { key: "admin.reason.ownerSuspended", vars: { reason: reason.slice(OWNER_SUSPENDED_PREFIX.length) } };
  }
  return null;
}

const AUDIT_TARGETS = ["USER", "SHOP", "COFFEE", "COMMENT"] as const;

/** Message key for an audit / report target type; null when unknown. */
export function auditTargetKey(type: string): `admin.target.${(typeof AUDIT_TARGETS)[number]}` | null {
  const k = AUDIT_TARGETS.find((x) => x === type);
  return k ? `admin.target.${k}` : null;
}
