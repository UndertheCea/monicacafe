// Short-lived caching of anonymous catalogue queries (#235). No imports: `node --test` loads this directly.
//
// Cached: filter options, the home page's sections, the sitemap's pages. They
// change a few times a day, so up to 60 s of staleness is invisible, and a burst of
// visitors costs the database one query a minute instead of one per visitor.
//
// Never cached: coffee listing and detail pages (filters, search, comments and
// stock must be fresh; the nonce'd CSP already makes each response per-request),
// anything with a viewer's Authorization header or cookie, and all mutations.

/** Seconds a cached catalogue answer is served before it is refetched. */
export const CATALOGUE_REVALIDATE = 60;
/** Seconds past that during which a failed refetch still serves the previous answer. */
export const CATALOGUE_STALE_IF_ERROR = 600;
/** Entries kept (home, filter options, sitemap pages); the oldest goes first. */
export const CATALOGUE_MAX_ENTRIES = 500;

type Entry = { value: unknown; at: number };

/**
 * An in-process cache whose entries are never served older than `ttlMs` (#930). Next's
 * `unstable_cache` is stale-while-revalidate: after a quiet night the first visitor got last
 * night's answer while it refreshed in the background. Here a stale entry is refetched first;
 * only when that fails is the old answer served, for at most `staleIfErrorMs` more. A failed
 * load is never stored, and concurrent misses of one key share a single load.
 */
export class TtlCache {
  readonly #entries = new Map<string, Entry>();
  readonly #pending = new Map<string, Promise<unknown>>();
  readonly #ttlMs: number;
  readonly #staleIfErrorMs: number;
  readonly #maxEntries: number;
  readonly #now: () => number;

  constructor(ttlMs: number, staleIfErrorMs: number, maxEntries: number, now: () => number = Date.now) {
    this.#ttlMs = ttlMs;
    this.#staleIfErrorMs = staleIfErrorMs;
    this.#maxEntries = maxEntries;
    this.#now = now;
  }

  async get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.#entries.get(key);
    if (hit && this.#now() - hit.at < this.#ttlMs) return hit.value as T;
    let pending = this.#pending.get(key) as Promise<T> | undefined;
    if (!pending) {
      pending = load()
        .then((value) => {
          this.#store(key, value);
          return value;
        })
        .finally(() => this.#pending.delete(key));
      this.#pending.set(key, pending);
    }
    try {
      return await pending;
    } catch (err) {
      const old = this.#entries.get(key);
      if (old && this.#now() - old.at < this.#ttlMs + this.#staleIfErrorMs) return old.value as T;
      throw err;
    }
  }

  #store(key: string, value: unknown) {
    this.#entries.delete(key);
    this.#entries.set(key, { value, at: this.#now() });
    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) break;
      this.#entries.delete(oldest);
    }
  }
}

/**
 * Cache key of a catalogue query: the document and its variables, with object
 * keys sorted so `{limit, offset}` and `{offset, limit}` share one entry (#361).
 */
export function catalogueCacheKey(doc: string, vars?: Record<string, unknown>): string {
  return `${doc}\u0000${stableJson(vars ?? {})}`;
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
