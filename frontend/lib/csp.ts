// Content-Security-Policy for every page (set by proxy.ts). No imports:
// `node --test` loads this directly.

/** Map tiles used by components/map (OSM for the demo; see question #10). */
export const MAP_TILE_ORIGIN = "https://tile.openstreetmap.org";

export interface CspOptions {
  /** Per-request nonce; Next adds it to its own <script> tags. */
  nonce: string;
  /** `next dev` needs eval for React Refresh and fast-refresh websockets. */
  dev: boolean;
  /** Browser-side GraphQL endpoint ("/graphql" or NEXT_PUBLIC_GRAPHQL_URL). */
  graphqlUrl: string;
  /** Where uploaded images are served from (MEDIA_URL = the API's MEDIA_PUBLIC_URL, read per request; empty = same origin). */
  mediaUrl: string;
  /**
   * Where browsers PUT presigned uploads (UPLOAD_URL = the API's S3_ENDPOINT, read per request; empty = same origin).
   * With MEDIA_URL empty the API also saves images under it (S3_ENDPOINT/S3_BUCKET/…), so images load from it too (#625).
   */
  uploadUrl?: string;
  /** SITE_URL: when https, adds upgrade-insecure-requests. */
  siteUrl?: string;
}

/** Where browsers POST CSP violation reports (app/api/csp-report). */
export const CSP_REPORT_PATH = "/api/csp-report";
/** Value of the Reporting-Endpoints header that `report-to csp` refers to. */
export const REPORTING_ENDPOINTS = `csp="${CSP_REPORT_PATH}"`;

/** Origin of an absolute http(s) URL, or null for relative / invalid ones. */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];

export function buildCsp({ nonce, dev, graphqlUrl, mediaUrl, uploadUrl, siteUrl }: CspOptions): string {
  const upload = originOf(uploadUrl ?? "");
  const media = originOf(mediaUrl) ?? (mediaUrl.trim() === "" ? upload : null);
  const api = originOf(graphqlUrl);
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'strict-dynamic' lets Next's nonce'd bootstrap load its chunks (and the
    // lazily imported Leaflet); hosts are ignored by CSP3 browsers.
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    // React and Leaflet set inline style attributes; Next injects <style> in dev.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": uniq(["'self'", "data:", "blob:", media, MAP_TILE_ORIGIN]),
    "font-src": ["'self'"],
    // GraphQL, the /api/auth route handlers (same origin) and presigned uploads.
    "connect-src": uniq(["'self'", api, media, upload, ...(dev ? ["ws:", "wss:"] : [])]),
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (originOf(siteUrl ?? "")?.startsWith("https:")) parts.push("upgrade-insecure-requests");
  // report-uri for older browsers, report-to (with Reporting-Endpoints) for the rest.
  parts.push(`report-uri ${CSP_REPORT_PATH}`, "report-to csp");
  return parts.join("; ");
}

/**
 * Browser features no page uses (Stage 1 has no camera, mic, location lookup,
 * payment sheet or USB): denying them means injected or third-party code can't
 * prompt for them either. Shop locations are typed or picked on the map, never
 * read from the device. Stage 2's ECPay checkout redirects, so `payment` stays off.
 */
export const DENIED_FEATURES = ["camera", "microphone", "geolocation", "payment", "usb"] as const;

/** The Permissions-Policy header value: every feature in `denied` gets an empty allowlist. */
export function buildPermissionsPolicy(denied: readonly string[] = DENIED_FEATURES): string {
  return [...new Set(denied)].map((f) => `${f}=()`).join(", ");
}
