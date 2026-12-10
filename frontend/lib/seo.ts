// Share-card (Open Graph / Twitter) and canonical metadata for the public pages.
// Pure (one pure sibling import), so `npm test` can load it; pages pass the result to Next's
// generateMetadata.

import { googleMapsUrl } from "./directions.ts";

export type ShareLocale = "zh-TW" | "en";

/**
 * Metadata for a page whose data failed to load: the page renders an error
 * panel, which search engines must not index (links on it may still be followed).
 * generateMetadata and the page share one React `cache()`d load, so both see the
 * same result (a rejected promise is memoised too); the page body itself cannot
 * set robots in Next, so the metadata catch is the one place to do it.
 */
export function errorPageMetadata(title: string): { title: string; robots: { index: false; follow: true } } {
  return { title, robots: { index: false, follow: true } };
}

export interface ShareInput {
  /** Public origin from siteBase(SITE_URL), no trailing slash. */
  base: string;
  /** Path of the page, starting with "/". */
  path: string;
  title: string;
  description: string;
  /** Used when the description is blank once whitespace is collapsed, so the tag isn't omitted. */
  fallback?: string;
  /** Candidate images, best first (absolute bucket URLs or site-relative paths). */
  images: (string | null | undefined)[];
  locale: ShareLocale;
  type?: "website" | "article";
}

const OG_LOCALE: Record<ShareLocale, string> = { "zh-TW": "zh_TW", en: "en_US" };

/**
 * The share picture for a page without one of its own (home, listings, map, a coffee without a photo,
 * #758): the site icon's "m", black on white, 1200 × 630 (`public/share.png`; the mark sits in the
 * middle so square crops keep it). Without it LINE / Facebook showed a bare text card for the home page.
 */
export const DEFAULT_SHARE_IMAGE = { path: "/share.png", width: 1200, height: 630 } as const;

/**
 * Absolute http(s) URL for `src` against `base`, or null for anything else. A
 * root-relative `src` ("/x", not "//host") is appended to `base` so a path prefix
 * in SITE_URL ("https://x.com/tw") is kept, as the sitemap does (#528).
 */
export function absoluteUrl(src: string, base: string): string | null {
  try {
    const rootRelative = src.startsWith("/") && !src.startsWith("//");
    const u = rootRelative ? new URL(base.replace(/\/+$/, "") + src) : new URL(src, base + "/");
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Description for cards: whitespace collapsed, cut at 160 characters with an ellipsis. */
export function shareDescription(text: string, max = 160): string {
  const s = text.replace(/\s+/g, " ").trim();
  const chars = [...s];
  return chars.length <= max ? s : chars.slice(0, max - 1).join("").trimEnd() + "…";
}

export function shareMetadata(i: ShareInput) {
  const url = absoluteUrl(i.path, i.base) ?? i.base;
  const own = i.images.map((s) => (s ? absoluteUrl(s, i.base) : null)).find((s) => s !== null) ?? null;
  const fallback = own ? null : absoluteUrl(DEFAULT_SHARE_IMAGE.path, i.base);
  const image = own ?? fallback;
  // Only the default's size is known; a seller's photo goes without (crawlers measure it).
  const size = fallback ? { width: DEFAULT_SHARE_IMAGE.width, height: DEFAULT_SHARE_IMAGE.height } : {};
  const description = shareDescription(i.description) || (i.fallback ? shareDescription(i.fallback) : "");
  const other: ShareLocale = i.locale === "en" ? "zh-TW" : "en";
  return {
    description,
    alternates: { canonical: url },
    openGraph: {
      type: i.type ?? "website",
      siteName: "Moni Cafe",
      url,
      title: i.title,
      description,
      locale: OG_LOCALE[i.locale],
      alternateLocale: [OG_LOCALE[other]],
      ...(image ? { images: [{ url: image, alt: i.title, ...size }] } : {}),
    },
    twitter: {
      card: image ? ("summary_large_image" as const) : ("summary" as const),
      title: i.title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

/**
 * Canonical path of a listing page (/coffees, /shops): filters, sort and search are dropped so every
 * combination points at one URL; only the page number is kept (page 1 = the bare path) (#195).
 * When `filtered` (a filter, sort or search is active) the page shows different content from the
 * unfiltered page N, so the canonical is the bare base path (#765).
 */
export function listingCanonicalPath(base: string, page: number, filtered = false): string {
  if (filtered) return base;
  const n = Number.isSafeInteger(page) && page > 1 ? page : 1;
  return n > 1 ? `${base}?page=${n}` : base;
}

/** Keyword-search results aren't worth indexing, but their links are: `noindex, follow` when `q` is set. */
export function listingRobots(
  q: string | null | undefined,
  pastEnd = false,
  failed = false,
): { index: false; follow: true } | undefined {
  // A ?page= past the last page shows only "back to page 1": a soft 404 (#402).
  // A list that failed to load shows the error panel, which must not be indexed either (#426).
  return failed || pastEnd || (q && q.trim()) ? { index: false, follow: true } : undefined;
}

// ---------------------------------------------------------------------------
// schema.org structured data (JSON-LD)
// ---------------------------------------------------------------------------

export interface JsonLdCoffee {
  id: string;
  name: string;
  description: string;
  imageUrls: string[];
  shop: { name: string };
  variants: { priceTwd: number; weightG: number; stock: number; isAvailable: boolean }[];
  /** provenanceFacts(coffee) from lib/provenance (passed in to keep this file import-free). */
  provenance?: [ProvenanceKey, string][];
  /** FILTER | ESPRESSO | OMNI; null / unknown is left out. */
  brewMethod?: string | null;
  /** The crop year; null or out of range (2000–2100) is left out. */
  harvestYear?: number | null;
}

/** English values for the "Roasted for" property (JSON-LD isn't localised). */
const BREW_VALUES: Record<string, string> = {
  FILTER: "Filter",
  ESPRESSO: "Espresso",
  OMNI: "Filter and espresso",
};

type ProvenanceKey = "coffee.producer" | "coffee.region" | "coffee.altitude";

const PROVENANCE_NAMES: Record<ProvenanceKey, string> = {
  "coffee.producer": "Producer",
  "coffee.region": "Region",
  "coffee.altitude": "Altitude",
};

/**
 * A schema.org Product for a published coffee. The offer covers the options a
 * buyer can pick now (available and in stock), InStock. With none in stock it
 * prices the available options (else all) and is OutOfStock.
 * Producer / region / altitude, the brew method and the
 * harvest year, when set, become additionalProperty PropertyValues.
 * One distinct price → an Offer; several → an AggregateOffer; both carry the
 * seller and itemCondition. No usable price → null: a Product without offers
 * is a Rich Results error, so the page emits no JSON-LD (#355, #740).
 */
export function coffeeJsonLd(c: JsonLdCoffee, base: string): Record<string, unknown> | null {
  const url = absoluteUrl(`/coffees/${c.id}`, base) ?? base;
  const images = c.imageUrls.map((s) => absoluteUrl(s, base)).filter((s): s is string => s !== null);
  // Same rule as the page's "from NT$X" (coffeeAvailability / isBuyable): available, in stock, ≥ NT$1 (#349, #358).
  const buyable = c.variants.filter((v) => v.isAvailable && v.stock > 0 && v.priceTwd >= 1);
  const inStock = buyable.length > 0;
  const available = c.variants.filter((v) => v.isAvailable);
  const priced = inStock ? buyable : available.length > 0 ? available : c.variants;
  const prices = priced.map((v) => v.priceTwd).filter((p) => Number.isInteger(p) && p > 0);

  if (prices.length === 0) return null;

  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    url,
    sku: c.id,
    name: c.name,
    brand: { "@type": "Brand", name: c.shop.name },
  };
  const description = shareDescription(c.description, 500);
  if (description) ld.description = description;
  if (images.length > 0) ld.image = images;
  const props: Record<string, string | number>[] = (c.provenance ?? [])
    .filter(([key, value]) => key in PROVENANCE_NAMES && value.trim() !== "")
    .map(([key, value]) => ({ "@type": "PropertyValue", name: PROVENANCE_NAMES[key], value }));
  const brew = c.brewMethod ? BREW_VALUES[c.brewMethod] : undefined;
  if (brew) props.push({ "@type": "PropertyValue", name: "Roasted for", value: brew });
  const harvest = c.harvestYear;
  if (typeof harvest === "number" && Number.isInteger(harvest) && harvest >= 2000 && harvest <= 2100) {
    props.push({ "@type": "PropertyValue", name: "Harvest year", value: String(harvest) });
  }
  if (props.length > 0) ld.additionalProperty = props;
  const availability = inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const common = {
    availability,
    url,
    itemCondition: "https://schema.org/NewCondition",
    seller: { "@type": "Organization", name: c.shop.name },
  };
  ld.offers =
    low === high
      ? { "@type": "Offer", price: low, priceCurrency: "TWD", ...common }
      : { "@type": "AggregateOffer", priceCurrency: "TWD", lowPrice: low, highPrice: high, offerCount: prices.length, ...common };
  return ld;
}

export interface JsonLdShop {
  slug: string;
  name: string;
  description: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  city: string;
  lat?: number | null;
  lng?: number | null;
}

/**
 * A schema.org Store for a shop page: name, description, images, the city as
 * its locality in Taiwan, and coordinates when the seller set valid ones.
 * The coffees go in a separate ItemList (shopCoffeesJsonLd): price-less Offers
 * around offer-less Products fail Google's Rich Results checks (#355).
 */
export function shopJsonLd(s: JsonLdShop, base: string): Record<string, unknown> {
  const url = absoluteUrl(`/shops/${encodeURIComponent(s.slug)}`, base) ?? base;
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": `${url}#store`,
    url,
    name: s.name,
    address: {
      "@type": "PostalAddress",
      addressCountry: "TW",
      ...(s.city ? { addressLocality: s.city } : {}),
    },
  };
  const description = shareDescription(s.description, 500);
  if (description) ld.description = description;
  const logo = s.logoUrl ? absoluteUrl(s.logoUrl, base) : null;
  if (logo) ld.logo = logo;
  const images = [s.bannerUrl, s.logoUrl].map((src) => (src ? absoluteUrl(src, base) : null)).filter((x): x is string => x !== null);
  if (images.length > 0) ld.image = images;
  const { lat, lng } = s;
  if (
    typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  ) {
    ld.geo = { "@type": "GeoCoordinates", latitude: lat, longitude: lng };
    // The same Google Maps link buyers see on the page (#293, #567).
    const map = googleMapsUrl({ lat, lng });
    if (map) ld.hasMap = map;
  }
  return ld;
}

/**
 * A schema.org ItemList of the coffees listed on a shop page (url + name each, no price: the
 * coffee's own page carries the Product). `offset` is the number of coffees on earlier pages, so
 * positions keep counting across pages. null when there are none.
 */
export function shopCoffeesJsonLd(
  coffees: { id: string; name: string }[],
  base: string,
  offset = 0,
): Record<string, unknown> | null {
  if (coffees.length === 0) return null;
  const start = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: coffees.map((c, i) => ({
      "@type": "ListItem",
      position: start + i + 1,
      url: absoluteUrl(`/coffees/${encodeURIComponent(c.id)}`, base) ?? base,
      name: c.name,
    })),
  };
}

/**
 * JSON for a <script type="application/ld+json"> body. `<`, `>` and `&` are
 * escaped so seller text can never close the script element or open a
 * comment, and U+2028/U+2029 so the output is also valid JavaScript.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
