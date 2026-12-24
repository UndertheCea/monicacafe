// A path Next can't decode (#926). Pure, no imports, so `npm test` can load it.

/** The rewrite target for such a path: no route matches it, so the branded 404 renders. */
export const BAD_PATH = "/_bad-path";

/**
 * Whether a request path has a malformed percent-encoding ("/shops/%E0", "/coffees/%C0%AF"). Next fails while
 * decoding the params of a dynamic segment and answers a bare 500 without our headers, so the proxy sends
 * these to the 404 page instead.
 */
export function badPathEncoding(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}
