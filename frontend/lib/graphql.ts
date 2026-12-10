import { GraphQLClient, GraphQLRequestError } from "./gqlClient";
import { UNAVAILABLE, parseGraphQLErrors, rateLimitedFromStatus, unavailableFromStatus } from "./errors";

import { sideTimeoutFetch, timeoutFetch } from "./fetch-timeout";
import { browserGraphqlUrl, serverGraphqlUrl } from "./endpoint";

// Server code talks to the backend directly (GRAPHQL_URL_INTERNAL, e.g.
// http://backend:4000/graphql inside docker compose); the browser calls
// /graphql on the page's own origin, behind nginx (lib/endpoint.ts, #210).
// Every client times out (lib/fetch-timeout.ts): 8 s on the server (#529, the auth BFF too, #756),
// 15 s in the browser (#757), so a hung backend fails with UNAVAILABLE instead of hanging a render
// or leaving a button disabled; a TimeoutError is not a GraphQLRequestError, so toApiError already
// maps it to UNAVAILABLE.
const env = {
  nodeEnv: process.env.NODE_ENV,
  publicUrl: process.env.NEXT_PUBLIC_GRAPHQL_URL,
  internalUrl: process.env.GRAPHQL_URL_INTERNAL,
};
const endpoint = typeof window === "undefined" ? serverGraphqlUrl(env) : browserGraphqlUrl(env, window.location.origin);

export const gqlClient = new GraphQLClient(endpoint, {
  fetch: sideTimeoutFetch,
  credentials: "include",
  // Catalogue data changes often in Stage 1; never serve stale lists.
  cache: "no-store",
});

/** Server-side client that passes the visitor's address on as X-Forwarded-For (for the API's per-IP limits). */
export function forwardingClient(xff: string | undefined) {
  if (!xff) return gqlClient;
  return new GraphQLClient(endpoint, { headers: { "X-Forwarded-For": xff }, cache: "no-store", fetch: timeoutFetch });
}

/**
 * Client for anonymous catalogue queries whose parsed answer may be shared for
 * a minute (lib/serverQuery.ts cachedServerQuery). It sends no cookies, no
 * Authorization and no per-visitor headers: a viewer's token must never be
 * attached to an answer that is shared. The fetch itself isn't cached: Next
 * would store any HTTP 200, and GraphQL errors arrive as 200 (#361).
 */
export const catalogueClient = new GraphQLClient(endpoint, { cache: "no-store", fetch: timeoutFetch });

/**
 * Client carrying the viewer's access token. The auth BFF also passes the
 * visitor's address (`xff`, from nginx's X-Real-IP) so per-IP limits and logs
 * see the visitor, not the frontend server (#295).
 */
export function authedClient(accessToken: string, xff?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (xff) headers["X-Forwarded-For"] = xff;
  return new GraphQLClient(endpoint, {
    headers,
    fetch: sideTimeoutFetch,
    credentials: "include",
    cache: "no-store",
  });
}

/** A GraphQL document string tagged with its result and variable types. */
export type TypedDocument<TData, TVars extends Record<string, unknown>> = string & {
  readonly __types?: { data: TData; vars: TVars };
};

export function typed<TData, TVars extends Record<string, unknown> = Record<string, never>>(
  doc: string,
): TypedDocument<TData, TVars> {
  return doc as TypedDocument<TData, TVars>;
}

export async function query<TData, TVars extends Record<string, unknown>>(
  doc: TypedDocument<TData, TVars>,
  vars?: TVars,
  client: GraphQLClient = gqlClient,
): Promise<TData> {
  return client.request<TData>(doc, vars);
}

/**
 * A failed API call. `code` is a backend code (see API_ERROR_CODES in
 * lib/errors.ts) or UNAVAILABLE when the server couldn't be reached;
 * `message` is English, for logs only — show t() messages chosen by code.
 */
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public field?: string,
    /** Seconds to wait, on RATE_LIMITED errors. */
    public retryAfter?: number,
    /** Bags this cart can still take, on a cart write that asked for too many (#311). */
    public available?: number,
  ) {
    super(message);
  }
}

/** Normalise any thrown value into an ApiError (network errors → UNAVAILABLE). */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof GraphQLRequestError) {
    // nginx's own 429 has no JSON body, so no `errors` to read (#214).
    const limited = err.response.errors ? undefined : rateLimitedFromStatus(err.response.status, err.response.headers.get("retry-after"));
    if (limited) return new ApiError(limited.code, limited.message, undefined, limited.retryAfter);
    // Likewise a 502 / 503 / 504 from the proxy is "can't reach the backend", not a bug (#527).
    const down = err.response.errors ? undefined : unavailableFromStatus(err.response.status);
    if (down) return new ApiError(down.code, down.message);
    const f = parseGraphQLErrors(err.response.errors);
    return new ApiError(f.code, f.message, f.field, f.retryAfter, f.available);
  }
  return unavailable();
}

/** The error for "couldn't reach the server". */
export const unavailable = () => new ApiError(UNAVAILABLE, "could not reach the server");
