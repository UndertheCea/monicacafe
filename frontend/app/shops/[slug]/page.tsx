import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { SHOP, SHOP_ARCHIVE } from "@/lib/api";
import { PAGE_SIZE, type SearchParams } from "@/lib/coffeeFilters";
import { serverQuery } from "@/lib/serverQuery";
import { t } from "@/lib/i18n/dict";
import { getLocale } from "@/lib/i18n/server";
import { errorPageMetadata, listingRobots, serializeJsonLd, shareMetadata, shopCoffeesJsonLd, shopJsonLd } from "@/lib/seo";
import { siteBase } from "@/lib/sitemap";
import { canonicalShopSlug, emptyLineupKey, parseShopPagePages, shopPageHref } from "@/lib/shopQuery";
import { CoffeeCard } from "@/components/coffees/CoffeeCard";
import { FollowButton } from "@/components/shops/FollowButton";
import { ReportButton } from "@/components/ReportButton";
import { ErrorState } from "@/components/ErrorState";
import { Pagination } from "@/components/Pagination";
import { PastLastPage } from "@/components/PastLastPage";
import { beyondEnd, pastLastPage } from "@/lib/pagination";
import { ShopLogo } from "@/components/shops/ShopLogo";
import { Page } from "@/components/Page";
import { Card, PageTitle, Picture, SectionTitle } from "@/components/ui";
import { pluralKey } from "@/lib/plural";
import { googleMapsUrl } from "@/lib/directions";

type Params = Promise<{ slug: string }>;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The shop page is the seller's storefront, not a search page (#158, #160),
// in the seller's lineup order (#161). Coffees with nothing to buy move to a
// sold-out archive below (#163). Old links with ?q / ?roast / ?sort … just
// show the full page; only ?page (lineup) and ?archive are read.
const loadShop = cache(async (slug: string, page: number) =>
  SLUG_RE.test(slug) ? (await serverQuery(SHOP, { slug, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })).shop : null,
);

// The archive is a query of its own: when it fails (null) the shop still
// renders, without the archive (#729).
const loadArchive = cache(async (slug: string, archive: number) => {
  if (!SLUG_RE.test(slug)) return null;
  try {
    return (await serverQuery(SHOP_ARCHIVE, { slug, limit: PAGE_SIZE, offset: (archive - 1) * PAGE_SIZE })).shop?.archive ?? null;
  } catch {
    return null;
  }
});

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const [{ slug }, sp, locale] = await Promise.all([params, searchParams, getLocale()]);
  try {
    const pages = parseShopPagePages(sp);
    const [shop, archive] = await Promise.all([loadShop(slug, pages.page), loadArchive(slug, pages.archive)]);
    if (!shop) return { title: t(locale, "shops.notFound") };
    return {
      title: shop.name,
      ...shareMetadata({
        base: siteBase(process.env.SITE_URL),
        path: shopPageHref(shop.slug, pages),
        title: shop.name,
        description: shop.description,
        fallback: t(locale, "shops.subtitle"),
        images: [shop.bannerUrl, shop.logoUrl],
        locale,
      }),
      // Either list past its last page shows only "back to page 1" (#402).
      robots: listingRobots(
        null,
        beyondEnd(shop.coffees.total, pages.page, PAGE_SIZE) || (archive !== null && beyondEnd(archive.total, pages.archive, PAGE_SIZE)),
      ),
    };
  } catch {
    return errorPageMetadata(t(locale, "error.title"));
  }
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<SearchParams>;
}) {
  const [{ slug }, sp, locale] = await Promise.all([params, searchParams, getLocale()]);
  const at = parseShopPagePages(sp);
  // /shops/My-Shop → /shops/my-shop (#936): slugs are stored lower case.
  const canonical = canonicalShopSlug(slug);
  if (canonical) permanentRedirect(shopPageHref(canonical, at));

  const archivePromise = loadArchive(slug, at.archive);
  let shop;
  try {
    shop = await loadShop(slug, at.page);
  } catch (err) {
    return <ErrorState locale={locale} error={err} />;
  }
  if (!shop) notFound();

  const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
  const archive = await archivePromise;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const base = siteBase(process.env.SITE_URL);
  const jsonLd = shopJsonLd(shop, base);
  // Owner on #293: buyers open the pin in Google Maps to navigate there (built from the stored point, #564).
  const mapsUrl = googleMapsUrl(shop);
  const coffeesLd = shopCoffeesJsonLd(shop.coffees.nodes, base, (at.page - 1) * PAGE_SIZE);

  return (
    <div>
      {/* Structured data (anonymous fetch: published coffees only); serializeJsonLd escapes seller text. */}
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      {coffeesLd && (
        <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: serializeJsonLd(coffeesLd) }} />
      )}
      {/* No banner: no block at all, just white space (#112). */}
      {shop.bannerUrl && (
        <div className="relative h-48 border-b border-line md:h-64">
          <Picture src={shop.bannerUrl} sizes="100vw" priority width={1200} height={256} alt="" />
        </div>
      )}

      <Page>
        <div className={`relative flex flex-col gap-4 sm:flex-row ${shop.bannerUrl ? "-mt-12 sm:items-start" : "pt-10 sm:items-center"}`}>
          <ShopLogo name={shop.name} logoUrl={shop.logoUrl} size="lg" className="outline-4 outline-white" />
          <div className={shop.bannerUrl ? "sm:pt-14" : ""}>
            <PageTitle>{shop.name}</PageTitle>
            {shop.city && <p className="text-sm text-muted">{shop.city}</p>}
            {mapsUrl && (
              <p className="text-sm">
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center text-ink underline underline-offset-4 hover:no-underline"
                >
                  {t(locale, "shops.openInMaps")}
                  <span className="sr-only">{t(locale, "common.newTab")}</span>
                </a>
              </p>
            )}
            <FollowButton shopId={shop.id} slug={shop.slug} followerCount={shop.followerCount} locale={locale} />
            <ReportButton targetType="SHOP" targetId={shop.id} shopId={shop.id} locale={locale} />
          </div>
        </div>

        {shop.description && (
          <p className="mt-6 max-w-3xl whitespace-pre-line leading-relaxed text-ink">{shop.description}</p>
        )}

        <section className="mt-10 pb-12" aria-labelledby="shop-coffees">
          <div className="mb-4 flex flex-wrap items-baseline gap-3">
            <SectionTitle id="shop-coffees">
              {t(locale, "shops.coffees")}
            </SectionTitle>
            <span className="text-sm text-muted">{t(locale, pluralKey("shops.coffeesCount", shop.coffees.total), { n: shop.coffees.total })}</span>
          </div>

          {shop.coffees.nodes.length === 0 && pastLastPage(shop.coffees.total, at.page, PAGE_SIZE) ? (
            <PastLastPage locale={locale} href={shopPageHref(shop.slug, { ...at, page: 1 })} />
          ) : shop.coffees.nodes.length === 0 ? (
            <Card className="p-10 text-center text-muted">
              <p>{t(locale, emptyLineupKey(archive?.total ?? null, shop.coffeeCount, shop.coffees.total))}</p>
            </Card>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {shop.coffees.nodes.map((c) => (
                <CoffeeCard key={c.id} coffee={c} locale={locale} />
              ))}
            </div>
          )}

          <Pagination
            locale={locale}
            sp={{}}
            page={at.page}
            pages={pageCount(shop.coffees.total)}
            base={`/shops/${shop.slug}`}
            hrefFor={(p) => shopPageHref(shop.slug, { ...at, page: p })}
          />

          {archive && archive.total > 0 && (
            <section id="archive" className="mt-14 border-t border-line pt-8" aria-labelledby="shop-archive">
              <div className="mb-4 flex flex-wrap items-baseline gap-3">
                <SectionTitle id="shop-archive">
                  {t(locale, "shops.archive")}
                </SectionTitle>
                <span className="text-sm text-muted">{t(locale, pluralKey("shops.coffeesCount", archive.total), { n: archive.total })}</span>
              </div>
              {/* Greyscale on the photo / tile only (.archive-grid, globals.css): text keeps full contrast (#231). */}
              {archive.nodes.length === 0 && pastLastPage(archive.total, at.archive, PAGE_SIZE) ? (
                <PastLastPage locale={locale} href={shopPageHref(shop.slug, { ...at, archive: 1 }, "archive")} />
              ) : (
                <div className="archive-grid grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {archive.nodes.map((c) => (
                    <CoffeeCard key={c.id} coffee={c} locale={locale} />
                  ))}
                </div>
              )}
              <Pagination
                locale={locale}
                sp={{}}
                page={at.archive}
                pages={pageCount(archive.total)}
                base={`/shops/${shop.slug}`}
                hrefFor={(p) => shopPageHref(shop.slug, { ...at, archive: p }, "archive")}
                label={t(locale, "shops.archivePages")}
              />
            </section>
          )}

          <Link href="/shops" className="mt-8 inline-block text-sm font-medium text-ink underline-offset-4 hover:underline">
            {t(locale, "shops.back")}
          </Link>
        </section>
      </Page>
    </div>
  );
}
