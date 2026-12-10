import type { MetadataRoute } from "next";
import { SITEMAP_COFFEES, SITEMAP_SHOPS } from "@/lib/api";
import { cachedServerQuery } from "@/lib/serverQuery";
import { CACHE_TAGS } from "@/lib/catalogueCache";
import { pageOffsets, siteBase, sitemapCapWarning, sitemapEntries, type SitemapCoffee, type SitemapShop } from "@/lib/sitemap";

// Built per request (SITE_URL is read from the runtime environment, not baked
// in at build time); the catalogue pages it lists come from the 60 s fetch
// cache (#235), so a crawler costs the database one query a minute.
export const dynamic = "force-dynamic";

const PAGE = 100; // the API's max page size
const MAX_PER_KIND = 20_000; // one sitemap file holds 50,000 URLs

async function collect<T>(kind: string, fetchPage: (offset: number) => Promise<{ total: number; nodes: T[] }>): Promise<T[]> {
  const first = await fetchPage(0);
  const warning = sitemapCapWarning(kind, first.total, MAX_PER_KIND);
  if (warning) console.warn(warning);
  const rest = await Promise.all(pageOffsets(first.total, PAGE, MAX_PER_KIND).slice(1).map(fetchPage));
  return [first, ...rest].flatMap((p) => p.nodes);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteBase(process.env.SITE_URL);
  let shops: SitemapShop[] = [];
  let coffees: SitemapCoffee[] = [];
  try {
    [shops, coffees] = await Promise.all([
      collect("shops", async (offset) => (await cachedServerQuery(SITEMAP_SHOPS, [CACHE_TAGS.sitemap], { limit: PAGE, offset })).shops),
      collect("coffees", async (offset) => (await cachedServerQuery(SITEMAP_COFFEES, [CACHE_TAGS.sitemap], { limit: PAGE, offset })).coffees),
    ]);
  } catch (err) {
    // API down: answer 500 rather than a valid sitemap with only the static
    // pages. A crawler keeps its previous copy after an error and retries,
    // instead of seeing every shop and coffee URL vanish (#679).
    console.error("sitemap: catalogue fetch failed", err);
    throw err;
  }
  return sitemapEntries(base, shops, coffees);
}
