// Pure helpers for API errors shared by the BFF route handlers, AuthProvider
// and forms. Only pure sibling imports, so `node --test` can load this file directly.
//
// The error contract with the backend (backend/graph/errors.go): every
// GraphQL error carries `extensions.code` (one of API_ERROR_CODES), plus
// `field` (the offending input) on BAD_USER_INPUT / CONFLICT and
// `retryAfter` (whole seconds) on RATE_LIMITED. `message` is English and for
// logs only: the UI picks a t() key from the code and field.
import { hasInvisibleChars } from "./textInput.ts";

/**
 * Codes the backend sends. A Go test (graph/errors_contract_test.go) fails
 * when this list and graph/errors.go drift apart.
 */
export const API_ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "BAD_USER_INPUT",
  "CONFLICT",
  "RATE_LIMITED",
  // A fixed cap was reached, e.g. 200 coffees per shop (#213).
  "LIMIT_REACHED",
  // A shop used up its daily image upload budget (#217).
  "UPLOAD_QUOTA",
  // A query too deep or too costly (backend graph/server.go). The site's own
  // queries never get it (a Go test runs them all against the limits), so it
  // falls through to each form's generic message.
  "QUERY_TOO_COMPLEX",
  // New comment or description text with a phone number, email, link or
  // LINE / IG / FB ID (#225); `field` names the input. See lib/moderation.ts.
  "CONTACT_INFO_NOT_ALLOWED",
  // A stock edit carried the stock last seen (expectedStock) and an order
  // changed it meanwhile (#277). See lib/dashboard/variantSave.ts.
  "STOCK_CHANGED",
  // The shop is suspended: read-only for its owner (#282). See lib/dashboard/takedown.ts.
  "SHOP_SUSPENDED",
  // An admin took the coffee down; no publish / duplicate / delete until restored (#282).
  "TAKEN_DOWN",
  // A seller tried to put a coffee from their own shop into their cart (#311).
  "OWN_SHOP",
  // The client went away mid-request (#708): only logs and metrics see it, so
  // no form has a message for it.
  "CLIENT_CLOSED_REQUEST",
  "INTERNAL_SERVER_ERROR",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Client-side only: the server couldn't be reached. */
export const UNAVAILABLE = "UNAVAILABLE";

export interface ApiErrorFields {
  code: string;
  message: string;
  field?: string;
  retryAfter?: number;
  /** Cart writes that ask for more than is left (BAD_USER_INPUT on `quantity`): bags this cart can still take, may be 0 (#311). */
  available?: number;
}

/** Fields of the first error in a GraphQL response's `errors` array. */
export function parseGraphQLErrors(errors: unknown): ApiErrorFields {
  const first: unknown = Array.isArray(errors) ? errors[0] : undefined;
  const obj = typeof first === "object" && first !== null ? (first as Record<string, unknown>) : {};
  const ext =
    typeof obj.extensions === "object" && obj.extensions !== null ? (obj.extensions as Record<string, unknown>) : {};
  const code = typeof ext.code === "string" && ext.code ? ext.code : "INTERNAL_SERVER_ERROR";
  const out: ApiErrorFields = { code, message: typeof obj.message === "string" ? obj.message : "GraphQL error" };
  if (typeof ext.field === "string" && ext.field) out.field = ext.field;
  const retry = retryAfterSeconds(ext.retryAfter);
  if (retry) out.retryAfter = retry;
  const available = availableCount(ext.available);
  if (available !== undefined) out.available = available;
  return out;
}

/** A whole number of bags >= 0 from the `available` extension, else undefined. */
export function availableCount(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;
}

/** Message key for a failed page load (server components). */
export function loadErrorKey(code: string): "error.unavailable" | "error.notFound" | "error.retry" {
  if (code === UNAVAILABLE) return "error.unavailable";
  if (code === "NOT_FOUND") return "error.notFound";
  return "error.retry";
}

/** Bilingual "try again in N seconds / minutes" message for RATE_LIMITED. */
export type RateLimitMessage = {
  key: "error.rateLimitedSec.one" | "error.rateLimitedSec.other" | "error.rateLimitedMin.one" | "error.rateLimitedMin.other";
  vars: { n: number };
};

/** Message for a RATE_LIMITED error; unknown waits read as one minute. */
export function rateLimitMessage(retryAfter?: number): RateLimitMessage {
  const s = retryAfter ?? 60;
  if (s < 60) return { key: s === 1 ? "error.rateLimitedSec.one" : "error.rateLimitedSec.other", vars: { n: s } };
  const m = Math.ceil(s / 60);
  return { key: m === 1 ? "error.rateLimitedMin.one" : "error.rateLimitedMin.other", vars: { n: m } };
}

/** Message for a failed page load: a rate-limited one says how long to wait (#925), the rest as `loadErrorKey`. */
export function loadErrorMessage(
  code: string,
  retryAfter?: number,
): RateLimitMessage | { key: ReturnType<typeof loadErrorKey>; vars?: undefined } {
  if (code === "RATE_LIMITED") return rateLimitMessage(retryAfter);
  return { key: loadErrorKey(code) };
}

/**
 * Message for a failed save / follow toggle (#779). NOT_FOUND means the coffee was
 * unpublished or the shop suspended since the page loaded, so "try again" can't help.
 */
export function toggleErrorMessage(
  kind: "save" | "follow",
  code: string | undefined,
  retryAfter?: number,
): RateLimitMessage | { key: "save.error" | "save.gone" | "follow.error" | "follow.gone" } {
  if (code === "RATE_LIMITED") return rateLimitMessage(retryAfter);
  if (code === "NOT_FOUND") return { key: kind === "save" ? "save.gone" : "follow.gone" };
  return { key: kind === "save" ? "save.error" : "follow.error" };
}

/** HTTP status the /api/auth route handlers answer with for a backend error code. */
export function authErrorStatus(code: string): number {
  // Every ApiErrorCode but INTERNAL_SERVER_ERROR is a refusal of the request,
  // so a 4xx; the client sees the code in the body (#465).
  const known: ApiErrorCode | typeof UNAVAILABLE | "" = (API_ERROR_CODES as readonly string[]).includes(code)
    ? (code as ApiErrorCode)
    : code === UNAVAILABLE
      ? UNAVAILABLE
      : "";
  switch (known) {
    case "UNAUTHENTICATED":
      return 401;
    case "BAD_USER_INPUT":
    case "CONTACT_INFO_NOT_ALLOWED":
    case "QUERY_TOO_COMPLEX":
      return 400;
    case "FORBIDDEN":
    case "SHOP_SUSPENDED":
    case "TAKEN_DOWN":
    case "OWN_SHOP":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
    case "STOCK_CHANGED":
      return 409;
    case "RATE_LIMITED":
    case "LIMIT_REACHED":
    case "UPLOAD_QUOTA":
      return 429;
    case "CLIENT_CLOSED_REQUEST":
      return 499; // nginx's "client closed request"; nobody is left to read it
    case UNAVAILABLE:
      return 503;
    case "INTERNAL_SERVER_ERROR":
    case "":
      return 500;
    default: {
      const unmapped: never = known;
      return unmapped;
    }
  }
}

/** A positive whole number of seconds from a retryAfter extension / header, else undefined. */
export function retryAfterSeconds(v: unknown): number | undefined {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
}

export type AuthErrorMessage =
  | { key: "auth.error.unavailable" | "auth.error.invalid" | "auth.error.taken" | "auth.error.generic" }
  | { key: "auth.error.suspended" }
  | { key: "auth.error.email" | "auth.error.password" | "auth.error.displayName" }
  | { key: "form.error.badChars" }
  | RateLimitMessage;

/**
 * `field` of the 403 FORBIDDEN the /api/auth handlers send when a request's
 * Origin isn't this site (the site opened on another host name, #646). It is
 * not a suspension or a refused delete, so forms show their generic error.
 */
export const ORIGIN_REFUSED_FIELD = "origin";

/**
 * Which bilingual message the login / register form shows for an error. `displayName`: the name register
 * sent, so one refused for invisible characters (a pasted zero-width space) says so (#500).
 */
export function authErrorMessage(
  mode: "login" | "register",
  code: string,
  field?: string,
  retryAfter?: number,
  displayName?: string,
): AuthErrorMessage {
  if (code === "RATE_LIMITED") return rateLimitMessage(retryAfter);
  if (code === "UNAVAILABLE") return { key: "auth.error.unavailable" };
  if (mode === "login" && code === "UNAUTHENTICATED") return { key: "auth.error.invalid" };
  if (code === "FORBIDDEN" && field === ORIGIN_REFUSED_FIELD) return { key: "auth.error.generic" };
  // Login answers FORBIDDEN only for a suspended account, after the right password (#224).
  if (mode === "login" && code === "FORBIDDEN") return { key: "auth.error.suspended" };
  if (code === "CONFLICT") return { key: "auth.error.taken" };
  // A display name carrying a phone number or handle (#286).
  if (code === "CONTACT_INFO_NOT_ALLOWED" && field === "displayName") return { key: "auth.error.displayName" };
  if (code === "BAD_USER_INPUT") {
    if (field === "email") return { key: "auth.error.email" };
    if (field === "password") return { key: "auth.error.password" };
    if (field === "displayName") {
      return displayName !== undefined && hasInvisibleChars(displayName)
        ? { key: "form.error.badChars" }
        : { key: "auth.error.displayName" };
    }
  }
  return { key: "auth.error.generic" };
}

/**
 * The login / register box an auth message belongs under, or null for one about the
 * whole form (wrong password, rate limit, …). An email that is already registered
 * goes under the email box, like every other email problem (#802).
 */
export function authErrorField(key: AuthErrorMessage["key"]): "displayName" | "email" | "password" | null {
  switch (key) {
    case "auth.error.email":
    case "auth.error.taken":
      return "email";
    case "auth.error.password":
      return "password";
    case "auth.error.displayName":
    case "form.error.badChars": // only register's display name (#500)
      return "displayName";
    default:
      return null;
  }
}

/**
 * The error for an HTTP 429 whose body isn't the API's JSON: nginx's own
 * request limit (limit_req, #214) answers with an HTML page and no
 * `extensions`. Any other status returns undefined. `retryAfter` is the
 * Retry-After header, if there is one.
 */
export function rateLimitedFromStatus(status: number, retryAfter?: unknown): ApiErrorFields | undefined {
  if (status !== 429) return undefined;
  const out: ApiErrorFields = { code: "RATE_LIMITED", message: "too many requests" };
  const secs = retryAfterSeconds(retryAfter);
  if (secs) out.retryAfter = secs;
  return out;
}

/**
 * The error for an HTTP 502 / 503 / 504 whose body has no GraphQL errors: the
 * proxy or an upstream answered with an HTML page because the backend is down
 * or slow. It reads the same as a network failure (UNAVAILABLE, see unavailable()
 * in lib/graphql.ts). Any other status returns undefined (#527).
 */
export function unavailableFromStatus(status: number): ApiErrorFields | undefined {
  if (status !== 502 && status !== 503 && status !== 504) return undefined;
  return { code: UNAVAILABLE, message: "could not reach the server" };
}
