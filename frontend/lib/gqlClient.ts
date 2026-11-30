// A small GraphQL-over-HTTP client (#592). It replaced graphql-request, whose
// peer `graphql` (a full parser) was shipped only to read operation names, and
// whose latest release pins graphql ≤ 16 (#316). It keeps the behaviour the site
// relies on; toApiError (lib/graphql.ts) maps a thrown GraphQLRequestError.

type FetchLike = (input: URL | RequestInfo, init?: RequestInit) => Promise<Response>;

export type GraphQLClientOptions = {
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  cache?: RequestCache;
  /** Defaults to the global fetch, looked up per call (tests and Next's patching apply). */
  fetch?: FetchLike;
};

/** What a failed request saw. `errors` is set only when the body was a GraphQL JSON result. */
export type GraphQLErrorResponse = {
  status: number;
  headers: Headers;
  errors?: unknown[];
  body: string;
};

/**
 * Thrown when the API answered but the request failed: any non-2xx status, or a
 * 2xx body carrying `errors` (GraphQL errors arrive as HTTP 200, so a cached
 * query must throw on them, #361). Network errors and timeouts are not wrapped.
 */
export class GraphQLRequestError extends Error {
  readonly response: GraphQLErrorResponse;

  // Plain fields, not parameter properties: `npm test` loads this file with Node's type stripping.
  constructor(response: GraphQLErrorResponse) {
    super(`GraphQL request failed (HTTP ${response.status})`);
    this.name = "GraphQLRequestError";
    this.response = response;
  }
}

const NAME_RE = /^\s*(?:query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/;

/**
 * The name of the document's operation, sent as `operationName` so the API's
 * logs and error reports name it. Our documents hold one operation each;
 * an anonymous `{ … }` or a document that opens with a comment gives undefined.
 */
export function operationName(doc: string): string | undefined {
  return NAME_RE.exec(doc)?.[1];
}

/** Parses a body as a GraphQL result: a JSON object with `data` and / or `errors`. */
export function parseResult(body: string): { data?: unknown; errors?: unknown[] } | undefined {
  let v: unknown;
  try {
    v = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (!("data" in o) && !("errors" in o)) return undefined;
  return { data: o.data, errors: Array.isArray(o.errors) ? o.errors : undefined };
}

export class GraphQLClient {
  private readonly url: string;
  private readonly options: GraphQLClientOptions;

  constructor(url: string, options: GraphQLClientOptions = {}) {
    this.url = url;
    this.options = options;
  }

  async request<TData>(doc: string, variables?: Record<string, unknown>): Promise<TData> {
    const { headers, credentials, cache } = this.options;
    const send: FetchLike = this.options.fetch ?? ((input, init) => fetch(input, init));
    const res = await send(this.url, {
      method: "POST",
      headers: {
        Accept: "application/graphql-response+json, application/json",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ query: doc, variables, operationName: operationName(doc) }),
      ...(credentials ? { credentials } : {}),
      ...(cache ? { cache } : {}),
    });
    const body = await res.text();
    const result = parseResult(body);
    const fail = () =>
      new GraphQLRequestError({ status: res.status, headers: res.headers, errors: result?.errors, body });
    if (!res.ok) throw fail();
    // A 2xx that isn't a GraphQL result: not a GraphQLRequestError, so it reads as UNAVAILABLE.
    if (!result) throw new Error(`GraphQL response was not JSON (HTTP ${res.status})`);
    if (result.errors?.length) throw fail();
    return result.data as TData;
  }
}
