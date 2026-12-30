// Pure auth helpers shared by the /api/auth route handlers and the browser
// AuthProvider. Only imports with a .ts extension, so `node --test` can load
// this file directly.
import { passwordLengthOk } from "./password.ts";
import { textLength } from "../textInput.ts";

/** Cookie holding the refresh token (httpOnly, scoped to /api/auth). */
export const REFRESH_COOKIE = "mc_rt";
/** Path the refresh cookie is scoped to — only the auth route handlers see it. */
export const REFRESH_COOKIE_PATH = "/api/auth";
/** Refresh tokens live 7 days on the backend; the cookie matches. */
export const REFRESH_MAX_AGE_S = 7 * 24 * 60 * 60;

/**
 * What a POST /api/auth/refresh outcome means for the session (#228). Only a
 * 401 says the session is over; a network error (`null`), a 5xx or a 429 may
 * be a hiccup, so the current session is kept and the refresh retried. A 403
 * is the handler refusing the request's Origin (the site opened on another
 * host name): no retry will pass it, so this tab is signed out (#646).
 */
export function refreshOutcome(status: number | null): "session" | "signedOut" | "retry" {
  if (status === null) return "retry";
  if (status === 401 || status === 403) return "signedOut";
  if (status >= 200 && status < 300) return "session";
  return "retry";
}

/** Backoff for retrying a failed refresh: 2 s, 5 s, 15 s, then every minute (#228). */
export function refreshRetryDelayMs(attempt: number): number {
  return [2_000, 5_000, 15_000][attempt] ?? 60_000;
}

/**
 * Session hint (#234): a readable, non-secret cookie set alongside the refresh
 * cookie and cleared with it. It says only "this browser may have a session",
 * so AuthProvider skips the refresh call for visitors who never signed in.
 */
export const SESSION_HINT_COOKIE = "mc_s";

/**
 * The `document.cookie` assignment that drops the session hint from page
 * JavaScript (#672): when the logout request never reached the route handler
 * (offline, proxy error), the httpOnly refresh cookie can't be cleared here,
 * but without the hint the next page load doesn't refresh, so the browser
 * stays signed out. The next sign-in overwrites the refresh cookie.
 */
export function clearSessionHintCookie(https: boolean): string {
  return `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${https ? "; Secure" : ""}`;
}

/** Whether a `document.cookie` string carries the session hint. */
export function hasSessionHint(cookieHeader: string): boolean {
  return cookieHeader.split(";").some((c) => c.trim().startsWith(SESSION_HINT_COOKIE + "="));
}

/**
 * Expiry (ms since epoch) from a JWT's `exp` claim, or null when the token is
 * malformed. Only decodes — the backend verifies signatures.
 */
export function jwtExpiryMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload: unknown = JSON.parse(atob(padded));
    if (typeof payload !== "object" || payload === null) return null;
    const exp = (payload as { exp?: unknown }).exp;
    return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * The access token's expiry on the browser's own clock (#622): the BFF sends the
 * remaining lifetime it measured on the server's clock, and adding that to the
 * moment the reply arrived means a browser clock that runs fast or slow doesn't
 * see every fresh token as already expired (and refresh every 5 s) or as good for
 * hours. Falls back to the absolute `expiresAt` when no usable lifetime came back;
 * a lifetime is capped at 15 minutes, the access token's longest.
 */
export function localExpiry(p: { expiresAt: number; expiresInMs?: unknown }, now: number): number {
  const ms = p.expiresInMs;
  if (typeof ms !== "number" || !Number.isFinite(ms)) return p.expiresAt;
  return now + Math.min(Math.max(ms, 0), 15 * 60_000);
}

/**
 * How long to wait before refreshing an access token that expires at
 * `expiresAt`: one minute early, never less than 5 s, and capped so a bogus
 * far-future expiry still refreshes within 15 minutes.
 */
export function refreshDelayMs(expiresAt: number, now: number): number {
  const early = expiresAt - now - 60_000;
  return Math.min(Math.max(early, 5_000), 15 * 60_000);
}

/**
 * Whether a path or URL (query and hash ignored) is the login, register or
 * menu page: never a place to return to after signing in (#463). Next redirects
 * "/login/" to "/login", so trailing slashes count as the same page.
 */
export function isAuthPath(pathOrUrl: string): boolean {
  const path = pathOrUrl.split(/[?#]/, 1)[0].replace(/(.)\/+$/, "$1");
  return path === "/login" || path === "/register" || path === "/menu";
}

/**
 * Sanitise a post-login redirect target: a path on this site only, so
 * `?next=` can't send people to another site. Browsers strip tabs and
 * newlines from URLs and treat "\\" like "/", so "/\t/evil.com" would
 * otherwise resolve to "//evil.com", another origin (#208). Control characters
 * and backslashes are refused outright, the value must resolve to our own
 * origin, and the parsed path (not the raw input) is returned.
 */
export function safeNext(
  next: string | null | undefined,
  fallback = "/",
  /** The language switch may return to /login, /register or /menu; a sign-in redirect may not (#463). */
  allowAuthPages = false,
): string {
  if (!next || !next.startsWith("/")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  const base = "http://x";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base) return fallback;
  const path = url.pathname;
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  if (path === "/api" || path.startsWith("/api/")) return fallback;
  if (!allowAuthPages && isAuthPath(path)) return fallback;
  return path + url.search + url.hash;
}

/** NFKC-fold and trim an email, like the backend's normaliseEmail (#731). */
export function foldEmail(email: string): string {
  // Format characters (zero-width space, LTR marks) come along from chats; the API drops them too (#878).
  return email.replace(/\p{Cf}/gu, "").normalize("NFKC").replace(/\p{Cf}/gu, "").trim();
}

/**
 * Light client-side checks; the backend re-validates everything. Pass
 * `password: null` to skip the length rule (login only needs it non-empty).
 */
export function validateCredentials(
  email: string,
  password: string | null,
  displayName?: string,
): "email" | "password" | "displayName" | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(foldEmail(email))) return "email";
  if (password !== null && !passwordLengthOk(password)) return "password";
  if (displayName !== undefined) {
    const n = textLength(displayName);
    if (n < 1 || n > 50) return "displayName";
  }
  return null;
}

/**
 * The client-side check before a login: a valid email and a non-empty
 * password. No length rule, because a password chosen before a rule existed
 * still has to work (the API's login checks none, #822).
 */
export function loginProblem(email: string, password: string): "auth.error.email" | "auth.error.invalid" | null {
  if (validateCredentials(email, null)) return "auth.error.email";
  if (!password) return "auth.error.invalid";
  return null;
}

/**
 * The visitor's address to pass on to the API (as X-Forwarded-For), from the
 * X-Real-IP header nginx sets to the TCP peer it saw. nginx overwrites any
 * X-Real-IP a client sends, so through nginx the visitor can't choose it.
 * Anyone who reaches the Next server directly can, which is why compose
 * publishes :3000 on 127.0.0.1 only and production must not expose it. The
 * client's own X-Forwarded-For is never passed on: a request sent straight to
 * the Next server could put a fresh made-up address in it on every login
 * attempt and so escape the per-IP limits (#211). Without a usable X-Real-IP
 * (a direct hit on :3000) nothing is passed on, and the API counts the request
 * against the Next server's own address, which only makes limits stricter.
 */
export function clientAddress(realIp: string | null): string | undefined {
  const v = (realIp ?? "").trim();
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(v)) return undefined;
  // A dotted quad, or something with at least two colons (IPv6).
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  if (v4) return v4.slice(1).every((o) => Number(o) <= 255) ? v : undefined;
  return /^[0-9a-fA-F]*(:[0-9a-fA-F]*){2,7}(:\d{1,3}(\.\d{1,3}){3})?$/.test(v) || /^[0-9a-fA-F:]*::[0-9a-fA-F:.]*$/.test(v)
    ? v
    : undefined;
}

/**
 * The token from an `Authorization: Bearer …` header, or null when the header
 * is missing, uses another scheme, or carries no token.
 */
export function bearerToken(header: string | null): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return m ? m[1] : null;
}

/**
 * Counts sign-ins and sign-outs in this tab (#344). A refresh that started
 * under an older count finished after the user logged out (or in as someone
 * else), so its result must not be applied: it would sign them back in.
 */
export function createAuthEpoch() {
  let n = 0;
  return {
    current: () => n,
    bump: () => ++n,
    stale: (startedAt: number) => startedAt !== n,
  };
}

/** Which user the private views were built for, and their remount key (#436). */
export interface SessionKey {
  userId: string | null;
  key: number;
}

/**
 * The next remount key for the signed-in subtree. It changes only when a
 * signed-in user replaces a different one (another tab signed in as someone
 * else), so views keyed on `status` alone don't keep the old user's data.
 * Signing out keeps the last user, so signing back in as them (or the inline
 * re-sign-in under a seller form, #228) doesn't remount anything.
 */
export function nextSessionKey(prev: SessionKey, nextUserId: string | null): SessionKey {
  if (nextUserId === null || nextUserId === prev.userId) return prev;
  if (prev.userId === null) return { userId: nextUserId, key: prev.key };
  return { userId: nextUserId, key: prev.key + 1 };
}

/**
 * A page the browser restored from its back/forward cache (#732) still holds
 * the session (and the private data) it had when the visitor left; a sign-out
 * or sign-in in the meantime, here or in another tab, never reached it. With
 * no hint cookie the session is gone: drop it at once. Otherwise ask the
 * server again (it may be another account now, or revoked).
 */
export function bfcacheRestoreAction(
  persisted: boolean,
  hasHint: boolean,
  status: "loading" | "authenticated" | "anonymous",
): "none" | "signOut" | "recheck" {
  if (!persisted || status === "loading") return "none";
  if (!hasHint) return status === "authenticated" ? "signOut" : "none";
  return "recheck";
}

/**
 * Sends a request that sets the session cookie (login, register) only once it
 * can't be overtaken by a refresh (#868): a late refresh reply for the old
 * cookie would put the old session back, or on a 401 clear the new one. Waits
 * for this tab's refresh in flight, however it ends, then sends under the
 * cross-tab refresh lock.
 */
export async function afterRefresh<T>(
  inflight: Promise<unknown> | null,
  lock: (fn: () => Promise<T>) => Promise<T>,
  send: () => Promise<T>,
): Promise<T> {
  await inflight?.catch(() => null);
  return lock(send);
}
