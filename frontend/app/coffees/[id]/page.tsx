import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { COFFEE, COFFEE_EXTRAS, isUUID } from "@/lib/api";
import { serverQuery } from "@/lib/serverQuery";
import { MORE_FROM_SHOP, SIMILAR_COFFEES, coffeeExtras } from "@/lib/moreFromShop";
import { t } from "@/lib/i18n/dict";
import { getLocale } from "@/lib/i18n/server";
import { provenanceFacts } from "@/lib/provenance";
import { coffeeJsonLd, errorPageMetadata, serializeJsonLd, shareMetadata } from "@/lib/seo";
import { siteBase } from "@/lib/sitemap";
import { CoffeeDetailView } from "@/components/coffees/CoffeeDetailView";
import { CommentList } from "@/components/coffees/CommentList";
import { AlsoLike } from "@/components/coffees/AlsoLike";
import { MoreFromShop } from "@/components/coffees/MoreFromShop";
import { SaveButton } from "@/components/coffees/SaveButton";
import { AddToCart } from "@/components/cart/AddToCart";
import { ErrorState } from "@/components/ErrorState";
import { Page } from "@/components/Page";

type Params = Promise<{ id: string }>;

// Deduplicate the fetch between generateMetadata and the page render.
const loadCoffee = cache(async (id: string) => (isUUID(id) ? (await serverQuery(COFFEE, { id })).coffee : null));

// "More from this shop" and "You may also like" come from a query of their own
// that may fail without taking the coffee down (#728): a failure hides both.
async function loadExtras(id: string) {
  try {
    return (await serverQuery(COFFEE_EXTRAS, { id, more: MORE_FROM_SHOP + 1, similar: SIMILAR_COFFEES })).coffee;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  const locale = await getLocale();
  try {
    const c = await loadCoffee(id);
    if (!c) return { title: t(locale, "coffee.notFound") };
    const title = `${c.name} · ${c.shop.name}`;
    return {
      title,
      ...shareMetadata({
        base: siteBase(process.env.SITE_URL),
        path: `/coffees/${c.id}`,
        title,
        description: c.description,
        fallback: t(locale, "coffees.subtitle"),
        images: [c.imageUrls[0], c.shop.logoUrl],
        locale,
        type: "article",
      }),
    };
  } catch {
    return errorPageMetadata(t(locale, "error.title"));
  }
}

export default async function CoffeeDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  const locale = await getLocale();

  // Both requests start together; only the coffee's own one is essential.
  const extrasPromise = isUUID(id) ? loadExtras(id) : Promise.resolve(null);
  let coffee;
  try {
    coffee = await loadCoffee(id);
  } catch (err) {
    return <ErrorState locale={locale} error={err} />;
  }
  if (!coffee) notFound();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const extras = coffeeExtras(await extrasPromise, coffee.id);

  const jsonLd = coffeeJsonLd(
    { ...coffee, provenance: provenanceFacts(coffee) },
    siteBase(process.env.SITE_URL),
  );

  return (
    <Page className="py-10">
      {/* Structured data for search engines. Public, published pages only (the
          draft preview never renders this page); serializeJsonLd escapes seller text. */}
      {jsonLd && (
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}
      <Link href="/coffees" className="text-sm font-medium text-ink underline-offset-4 hover:underline">
        {t(locale, "coffee.back")}
      </Link>

      <CoffeeDetailView
        coffee={coffee}
        locale={locale}
        actions={<SaveButton coffeeId={coffee.id} saveCount={coffee.saveCount} locale={locale} />}
        purchase={<AddToCart variants={coffee.variants} locale={locale} />}
      />

      <CommentList
        coffeeId={coffee.id}
        isPublished={coffee.isPublished}
        comments={coffee.comments} total={coffee.commentCount} locale={locale} />

      <MoreFromShop coffees={extras.fromShop} total={extras.moreTotal} shop={coffee.shop} locale={locale} />

      <AlsoLike coffees={extras.alsoLike} locale={locale} />
    </Page>
  );
}
