/** How long a server-side GraphQL fetch may take before it is aborted (#529). */
export const SERVER_FETCH_TIMEOUT_MS = 8000;

type FetchLike = (input: URL | RequestInfo, init?: RequestInit) => Promise<Response>;

/**
 * Wraps `base` so every request carries `AbortSignal.timeout(ms)`, combined with
 * the caller's own signal (AbortSignal.any) when there is one. A hung backend then
 * fails the request with a TimeoutError instead of hanging SSR for ever; toApiError
 * turns that into UNAVAILABLE.
 */
export function withTimeout(base: FetchLike, ms: number = SERVER_FETCH_TIMEOUT_MS): FetchLike {
  return (input, init) => {
    const timeout = AbortSignal.timeout(ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return base(input, { ...init, signal });
  };
}

/** fetch with the server-side timeout; looks `fetch` up per call so tests and Next's patching still apply. */
export const timeoutFetch: FetchLike = (input, init) => withTimeout(fetch)(input, init);

/**
 * How long a browser request to our own origin (/graphql, /api/auth/*) may take (#757). Below nginx's
 * 30 s proxy_read_timeout, so the visitor sees our UNAVAILABLE message and the button comes back instead
 * of waiting for nginx's 504 (or for ever without nginx); above the 8 s server timeout, so a server-side
 * timeout still answers first with its own JSON.
 */
export const BROWSER_FETCH_TIMEOUT_MS = 15000;

/** The timeout for this side: the server's 8 s (#529) or the browser's 15 s (#757). */
export function fetchTimeoutMs(onServer: boolean): number {
  return onServer ? SERVER_FETCH_TIMEOUT_MS : BROWSER_FETCH_TIMEOUT_MS;
}

/** fetch with the browser timeout (AuthProvider's /api/auth/* calls, #757). */
export const browserTimeoutFetch: FetchLike = (input, init) => withTimeout(fetch, BROWSER_FETCH_TIMEOUT_MS)(input, init);

/**
 * fetch with the timeout of whichever side runs it: every GraphQL client uses this, so no request
 * (server render, auth BFF or browser) waits on a hung backend for ever (#529, #756, #757).
 */
export const sideTimeoutFetch: FetchLike = (input, init) =>
  withTimeout(fetch, fetchTimeoutMs(typeof window === "undefined"))(input, init);
