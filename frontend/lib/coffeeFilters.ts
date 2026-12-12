import type { CoffeeFilter } from "./api";
import { clampPage } from "./pagination.ts";
import { parseIdParam, parseInStockParam, parseSearchParam, parseSortParam, priceRange, type SortParam } from "./coffeeQuery.ts";

export type SearchParams = Record<string, string | string[] | undefined>;

export const PAGE_SIZE = 12;

function one(v: string | string[] | undefined): string | undefined {
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s : undefined;
}

function wholeNTD(v: string | undefined): number | undefined {
  if (!v) return undefined;
  // NFKC folds full-width digits and "，"; only correctly grouped thousands lose their commas (#730).
  const t = v.normalize("NFKC").trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(t)) return undefined;
  const digits = t.replace(/,/g, "");
  return /^\d{1,7}$/.test(digits) ? Number(digits) : undefined;
}

/** Every query param /coffees reads; a test checks links to /coffees only use these. */
export const COFFEE_PARAM = {
  search: "q",
  origin: "origin",
  variety: "variety",
  process: "process",
  min: "min",
  max: "max",
  instock: "instock",
  sort: "sort",
  page: "page",
} as const;
export const COFFEE_SEARCH_PARAMS: readonly string[] = Object.values(COFFEE_PARAM);

/**
 * Parse `/coffees?q=…&origin=…&variety=…&process=…&min=…&max=…&instock=1&sort=…&page=2`
 * into a CoffeeFilter, sort + page. The roast, brew, flavour, harvest,
 * cup-profile and altitude params the page once had (`?roast`, `?brew`, `?flavor`,
 * `?harvest`, `?acidity`, `?sweet`, `?body`, `?altitude`) are ignored, so old
 * links show the unfiltered list (owner, #166).
 */
export function parseCoffeeSearch(sp: SearchParams): { filter: CoffeeFilter; sort: SortParam; page: number } {
  const filter: CoffeeFilter = {
    originCountryId: parseIdParam(sp[COFFEE_PARAM.origin]),
    varietyId: parseIdParam(sp[COFFEE_PARAM.variety]),
    processingMethodId: parseIdParam(sp[COFFEE_PARAM.process]),
    search: parseSearchParam(sp[COFFEE_PARAM.search]),
    ...priceRange(wholeNTD(one(sp[COFFEE_PARAM.min])), wholeNTD(one(sp[COFFEE_PARAM.max]))),
    inStock: parseInStockParam(sp[COFFEE_PARAM.instock]) || undefined,
  };
  // Drop undefined keys so the GraphQL variables stay minimal.
  for (const k of Object.keys(filter) as (keyof CoffeeFilter)[]) {
    if (filter[k] === undefined) delete filter[k];
  }
  return { filter, sort: parseSortParam(sp[COFFEE_PARAM.sort]), page: parsePage(sp) };
}

/** Parse a 1-based `?page=` param (anything invalid → 1, at most MAX_PAGE, #399). */
export function parsePage(sp: SearchParams): number {
  return clampPage(Number.parseInt(one(sp[COFFEE_PARAM.page]) ?? "1", 10));
}

/** Build a URL on `base` preserving current params, overriding `page`. */
export function pageHref(sp: SearchParams, page: number, base = "/coffees"): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const s = one(v);
    if (s && k !== COFFEE_PARAM.page) params.set(k, s);
  }
  if (page > 1) params.set(COFFEE_PARAM.page, String(page));
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
