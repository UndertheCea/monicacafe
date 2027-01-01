// URL ⇄ API mapping for the /shops sort. Imports only `.ts` paths, so `npm test`
// can load it directly.

import { clampPage } from "./pagination.ts";
import { apiLength, dropFormatChars } from "./textInput.ts";

export type ShopSort = "NEWEST" | "NAME" | "MOST_COFFEES" | "MOST_FOLLOWED";

/** `?sort=` values in the order the dropdown lists them ("" = newest, the default). */
export const SHOP_SORT_PARAMS = ["", "name", "coffees", "followers"] as const;
export type ShopSortParam = (typeof SHOP_SORT_PARAMS)[number];

const TO_API: Record<ShopSortParam, ShopSort> = {
  "": "NEWEST",
  name: "NAME",
  coffees: "MOST_COFFEES",
  followers: "MOST_FOLLOWED",
};

/** Parse `/shops?sort=`; anything unknown falls back to newest (""). */
export function parseShopSortParam(v: string | string[] | undefined): ShopSortParam {
  const s = (Array.isArray(v) ? v[0] : v)?.trim().toLowerCase() ?? "";
  return (SHOP_SORT_PARAMS as readonly string[]).includes(s) ? (s as ShopSortParam) : "";
}

/**
 * The longest `?city=` the API accepts (`maxCityLen` in backend/graph/helpers.go;
 * a Go test keeps the two equal). A longer value would be BAD_USER_INPUT.
 */
export const CITY_MAX_CHARS = 40;

/**
 * Parse `/shops?city=` (#457): the first value, without format characters (as the
 * API drops them, #1051) and trimmed. The store compares the
 * city exactly, so inner spaces are kept as typed; a blank value, one longer
 * than the API allows or one with control characters is no filter at all, so
 * a mangled link shows every shop instead of the error page.
 */
export function parseCityParam(v: string | string[] | undefined): string | undefined {
  const s = dropFormatChars((Array.isArray(v) ? v[0] : v) ?? "").trim();
  if (!s || apiLength(s) > CITY_MAX_CHARS || /\p{Cc}/u.test(s)) return undefined;
  return s;
}

/** The GraphQL `sort` argument for a `?sort=` value. */
export function shopSortForApi(p: ShopSortParam): ShopSort {
  return TO_API[p];
}

/**
 * A /shops URL for a search + sort (page 1). Blank / default values are left
 * out, so "clear search" with the default sort is just /shops.
 */
export function shopListHref(p: { q?: string; sort?: ShopSortParam; city?: string }): string {
  const params = new URLSearchParams();
  const q = p.q?.trim();
  if (q) params.set("q", q);
  const city = p.city?.trim();
  if (city) params.set("city", city);
  if (p.sort) params.set("sort", p.sort);
  const qs = params.toString();
  return qs ? `/shops?${qs}` : "/shops";
}

/**
 * React key for the /shops search + sort form (#862). Like `filterFormKey` on /coffees (#492): the
 * uncontrolled `<select>` ignores a new `defaultValue` after a soft navigation, so the form is
 * remounted whenever the URL's values change.
 */
export function shopFormKey(p: { q?: string; city?: string; sort: ShopSortParam }): string {
  return JSON.stringify([p.sort, p.q ?? "", p.city ?? ""]);
}

/** The shop page's two paged lists: the current lineup and the sold-out archive (#163). */
export interface ShopPagePages {
  page: number;
  archive: number;
}

/** `?page=` and `?archive=` on a shop page; anything not a positive integer is page 1, at most MAX_PAGE (#399). */
export function parseShopPagePages(sp: Record<string, string | string[] | undefined>): ShopPagePages {
  const num = (v: string | string[] | undefined) => clampPage(Number.parseInt((Array.isArray(v) ? v[0] : v) ?? "", 10));
  return { page: num(sp.page), archive: num(sp.archive) };
}

/**
 * A shop page URL for a lineup page and an archive page, page 1 left out, so
 * paging one list keeps the other where it was. An archive page links to the
 * archive heading.
 */
export function shopPageHref(slug: string, p: ShopPagePages, anchor?: "archive"): string {
  const params = new URLSearchParams();
  if (p.page > 1) params.set("page", String(p.page));
  if (p.archive > 1) params.set("archive", String(p.archive));
  const qs = params.toString();
  return `/shops/${encodeURIComponent(slug)}${qs ? `?${qs}` : ""}${anchor ? `#${anchor}` : ""}`;
}

const SHOP_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The slug a shop URL should have been written with, when the one in the URL
 * differs only by case or full-width forms (/shops/My-Shop → my-shop, #936);
 * null when the URL is already canonical or no casing makes it a slug. Slugs
 * are stored lower case, and the page looks them up exactly. Next hands the
 * page its param still percent-encoded (/shops/%EF%BD%8D…), so it is decoded
 * first; a malformed escape is no slug (#1080).
 */
export function canonicalShopSlug(slug: string): string | null {
  let v: string;
  try {
    v = decodeURIComponent(slug).normalize("NFKC").toLowerCase();
  } catch {
    return null;
  }
  return v !== slug && v.length >= 3 && v.length <= 48 && SHOP_SLUG_RE.test(v) ? v : null;
}

/**
 * What an empty lineup says. The sold-out archive comes from a query of its
 * own that may fail (#729, `archiveTotal` null); then the shop's published
 * count tells whether anything is in the archive at all.
 */
export function emptyLineupKey(
  archiveTotal: number | null,
  coffeeCount: number,
  lineupTotal: number,
): "shops.allSoldOut" | "shops.noCoffees" {
  const soldOut = archiveTotal ?? coffeeCount - lineupTotal;
  return soldOut > 0 ? "shops.allSoldOut" : "shops.noCoffees";
}
