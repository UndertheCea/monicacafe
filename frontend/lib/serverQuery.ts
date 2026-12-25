// query() for server components and other server-side renders.
import { headers } from "next/headers";
import { clientAddress } from "./auth/token";
import { catalogueClient, forwardingClient, query, type TypedDocument } from "./graphql";
import { CATALOGUE_MAX_ENTRIES, CATALOGUE_REVALIDATE, CATALOGUE_STALE_IF_ERROR, TtlCache, catalogueCacheKey } from "./catalogueCache";

// One per server process: each frontend instance asks the API once a minute per query.
const catalogue = new TtlCache(CATALOGUE_REVALIDATE * 1000, CATALOGUE_STALE_IF_ERROR * 1000, CATALOGUE_MAX_ENTRIES);

/**
 * Run an anonymous query from the server, passing the visitor's address on
 * (nginx's X-Real-IP; see clientAddress).
 * The API limits requests per client IP (RATE_LIMIT_GRAPHQL_IP): without this
 * every page render would count against this server's own address, and all
 * visitors would share one budget.
 */
export async function serverQuery<TData, TVars extends Record<string, unknown>>(
  doc: TypedDocument<TData, TVars>,
  vars?: TVars,
): Promise<TData> {
  let xff: string | undefined;
  try {
    xff = clientAddress((await headers()).get("x-real-ip"));
  } catch {
    // Not inside a request (e.g. a build-time render): nothing to pass on.
  }
  return query(doc, vars, forwardingClient(xff));
}

/**
 * An anonymous catalogue query whose answer is shared for CATALOGUE_REVALIDATE
 * seconds (#235), and never served older than that unless the refetch fails (#930).
 * Use only for data that is the same for everyone. Because the request carries
 * nothing per-visitor it counts against this server's own address in the API's
 * per-IP limit, which is fine at one request per minute.
 *
 * The parsed answer is cached, not the HTTP response: the client throws on
 * a body with `errors` (sent as HTTP 200), and a thrown call is never stored,
 * so one failed query doesn't break the page for everyone for a minute (#361).
 */
export function cachedServerQuery<TData, TVars extends Record<string, unknown>>(
  doc: TypedDocument<TData, TVars>,
  vars?: TVars,
): Promise<TData> {
  return catalogue.get(catalogueCacheKey(doc, vars), () => query(doc, vars, catalogueClient));
}
