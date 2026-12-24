import { cardImageLoading } from "@/lib/cardImage";
import { pluralKey } from "@/lib/plural";
import type { Metadata } from "next";
import { cache } from "react";
import { BROWSE_FILTER_OPTIONS, COFFEES, SEARCH_TERMS } from "@/lib/api";
import { cardSearchFields, findSearchMatch, optionalSearchTerms } from "@/lib/searchMatch";
import Link from "next/link";
import { beyondEnd, pastLastPage } from "@/lib/pagination";
import { PastLastPage } from "@/components/PastLastPage";
import { PAGE_SIZE, pageHref, parseCoffeeSearch, type SearchParams } from "@/lib/coffeeFilters";
import { clearFiltersHref, filterFormKey, hasFiltersBesidesSearch, sortForApi } from "@/lib/coffeeQuery";
import { activeFilterCount, filterChips } from "@/lib/filterChips";
import { cachedServerQuery, serverQuery } from "@/lib/serverQuery";
import { CACHE_TAGS } from "@/lib/catalogueCache";
import { pick, t } from "@/lib/i18n/dict";
import { getLocale } from "@/lib/i18n/server";
import { listingCanonicalPath, listingRobots, shareMetadata } from "@/lib/seo";
import { siteBase } from "@/lib/sitemap";
import { CoffeeCard } from "@/components/coffees/CoffeeCard";
import { FilterChips } from "@/components/coffees/FilterChips";
import { FilterPanel } from "@/components/coffees/FilterPanel";
import { FilterSidebar } from "@/components/coffees/FilterSidebar";
import { ErrorState } from "@/components/ErrorState";
import { Pagination } from "@/components/Pagination";
import { Page } from "@/components/Page";
import { Card, PageTitle, SectionTitle } from "@/components/ui";

type CoffeeSearch = ReturnType<typeof parseCoffeeSearch>;

// One load per request for generateMetadata and the page (React cache() compares
// arguments by identity, so the parsed search goes in as a JSON string): the
// metadata needs the total to mark a past-the-end page noindex (#402).
const loadCoffees = cache((key: string) => {
  const { filter, sort, page } = JSON.parse(key) as CoffeeSearch;
  return serverQuery(COFFEES, {
    filter,
    sort: sortForApi(sort),
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
    withDescription: Boolean(filter.search),
  });
});
const coffeesFor = (s: CoffeeSearch) => loadCoffees(JSON.stringify(s));
// The filter options, once per request too, so the metadata and the page agree on a failure (#426).
const loadOptions = cache(() => cachedServerQuery(BROWSE_FILTER_OPTIONS, [CACHE_TAGS.filterOptions]));

/**
 * What the metadata needs to know about this request's list: past the last page,
 * or failed (the page then shows its error panel). Both are noindex (#402, #426).
 */
async function coffeesStatus(s: CoffeeSearch): Promise<{ pastEnd: boolean; failed: boolean }> {
  try {
    const [, list] = await Promise.all([loadOptions(), coffeesFor(s)]);
    return { pastEnd: beyondEnd(list.coffees.total, s.page, PAGE_SIZE), failed: false };
  } catch {
    return { pastEnd: false, failed: true };
  }
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  const [sp, locale] = await Promise.all([searchParams, getLocale()]);
  const parsed = parseCoffeeSearch(sp);
  const { filter, page } = parsed;
  const title = t(locale, "coffees.title");
  const status = await coffeesStatus(parsed);
  return {
    title,
    ...shareMetadata({
      base: siteBase(process.env.SITE_URL),
      path: listingCanonicalPath("/coffees", page, Object.keys(filter).length > 0 || parsed.sort !== ""),
      title,
      description: t(locale, "coffees.subtitle"),
      images: [],
      locale,
    }),
    robots: listingRobots(filter.search, status.pastEnd, status.failed),
  };
}

export default async function CoffeesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const locale = await getLocale();
  const parsed = parseCoffeeSearch(sp);
  const { filter, sort, page } = parsed;

  let data;
  try {
    const [options, list, terms] = await Promise.all([
      loadOptions(),
      coffeesFor(parsed),
      // Only the "Matched: …" lines need these; a failed lookup drops them, not the results (#427).
      optionalSearchTerms(filter.search, (q) => serverQuery(SEARCH_TERMS, { q })),
    ]);
    data = { options, list: list.coffees, terms };
  } catch (err) {
    return <ErrorState locale={locale} error={err} />;
  }

  const { options, list, terms } = data;
  const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const q = filter.search;
  const filtered = hasFiltersBesidesSearch(filter);
  const chips = filterChips(filter, sp, "/coffees", { search: true });
  const active = activeFilterCount(filter);
  const names = new Map<string, string>([
    ...options.originCountries.map((o) => [o.id, pick(locale, o.nameZh, o.nameEn)] as const),
    ...options.coffeeVarieties.map((v) => [v.id, v.name] as const),
    ...options.processingMethods.map((m) => [m.id, pick(locale, m.nameZh, m.nameEn)] as const),
  ]);

  return (
    <Page className="py-10">
      <header className="mb-8">
        <PageTitle>{t(locale, "coffees.title")}</PageTitle>
        <p className="mt-2 text-muted">{t(locale, "coffees.subtitle")}</p>
      </header>

      {/* Sidebar from md (768px): tablets and half-width windows keep the desktop layout (#165). */}
      <div className="grid gap-8 md:grid-cols-[15rem_1fr] lg:grid-cols-[18rem_1fr]">
        <aside className="md:sticky md:top-20 md:self-start">
          <FilterPanel
            summary={active > 0 ? t(locale, "filter.toggleCount", { n: active }) : t(locale, "filter.title")}
            title={t(locale, "filter.title")}
            closeLabel={t(locale, "filter.close")}
          >
            {/* Remount when the URL's filters change: a chip / Clear / sort link is a soft navigation (#492). */}
            <FilterSidebar
              key={filterFormKey(filter, sort)}
              locale={locale}
              filter={filter}
              sort={sort}
              origins={options.originCountries}
              varieties={options.coffeeVarieties}
              methods={options.processingMethods}
            />
          </FilterPanel>
        </aside>

        <section>
          {/* Always an h2 before the h3 cards: below md the "Filters" h2 is hidden (#715). */}
          {q ? (
            <SectionTitle className="mb-1" data-results-heading tabIndex={-1}>{t(locale, "coffees.results", { q })}</SectionTitle>
          ) : (
            <SectionTitle className="sr-only" data-results-heading tabIndex={-1}>{t(locale, "coffees.resultsAll")}</SectionTitle>
          )}
          <p aria-live="polite" className="mb-4 text-sm text-muted">{t(locale, pluralKey("coffees.count", list.total), { n: list.total })}</p>
          <FilterChips locale={locale} chips={chips} names={names} clearHref={clearFiltersHref(q, sort)} />

          {list.nodes.length === 0 && pastLastPage(list.total, page, PAGE_SIZE) ? (
            <PastLastPage locale={locale} href={pageHref(sp, 1)} />
          ) : list.nodes.length === 0 ? (
            <Card className="p-10 text-center text-muted">
              <p>{q ? t(locale, "coffees.emptySearch", { q }) : t(locale, "coffees.empty")}</p>
              {(q || filtered) && (
                <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2">
                  {q && (
                    <Link
                      href={pageHref({ ...sp, q: undefined }, 1)}
                      className="text-sm font-semibold text-ink underline-offset-4 hover:underline"
                    >
                      {t(locale, "coffees.clearSearch")}
                    </Link>
                  )}
                  {filtered && (
                    <Link
                      href={clearFiltersHref(q, sort)}
                      className="text-sm font-semibold text-ink underline-offset-4 hover:underline"
                    >
                      {t(locale, "coffees.clearFilters")}
                    </Link>
                  )}
                </div>
              )}
            </Card>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {list.nodes.map((c, i) => (
                <CoffeeCard
                  key={c.id}
                  coffee={c}
                  locale={locale}
                  imageLoading={cardImageLoading(i)}
                  match={terms.length > 0 ? findSearchMatch(cardSearchFields(c, locale), terms) : null}
                />
              ))}
            </div>
          )}

          <Pagination locale={locale} sp={sp} page={page} pages={pages} base="/coffees" />
        </section>
      </div>
    </Page>
  );
}
