import { cardImageLoading } from "@/lib/cardImage";
import type { Metadata } from "next";
import Link from "next/link";
import { HOME } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";
import { cachedServerQuery } from "@/lib/serverQuery";
import { CACHE_TAGS } from "@/lib/catalogueCache";
import { t, type Locale } from "@/lib/i18n/dict";
import { getLocale } from "@/lib/i18n/server";
import { shareMetadata } from "@/lib/seo";
import { siteBase } from "@/lib/sitemap";
import { CoffeeCard } from "@/components/coffees/CoffeeCard";
import { FollowingFeed } from "@/components/coffees/FollowingFeed";
import { ShopCard } from "@/components/shops/ShopCard";
import { Page } from "@/components/Page";
import { Card, SectionTitle } from "@/components/ui";

// The tab title stays the root layout's "Moni Cafe"; the share card and description follow the reader's
// language instead of the layout's mixed-language fallback (#195).
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return shareMetadata({
    base: siteBase(process.env.SITE_URL),
    path: "/",
    title: BRAND_NAME,
    description: t(locale, "home.lead"),
    images: [],
    locale,
  });
}

const POPULAR_COUNT = 4;
const FEATURED_SHOPS = 3;

export default async function HomePage() {
  const locale = await getLocale();

  // The hero and feature grid are static; if the API is down the home page
  // still renders and the data sections show a short notice instead.
  const home = await cachedServerQuery(HOME, [CACHE_TAGS.home], { popular: POPULAR_COUNT, shops: FEATURED_SHOPS }).catch(() => null);

  const why = [
    { title: t(locale, "home.why1Title"), body: t(locale, "home.why1Body") },
    { title: t(locale, "home.why2Title"), body: t(locale, "home.why2Body") },
    { title: t(locale, "home.why3Title"), body: t(locale, "home.why3Body") },
  ];

  return (
    <div>
      {/* Hero */}
      {/* Hero: the tagline and intro only, no headline or buttons (owner, #186). The
          page's one h1 stays for screen readers. */}
      <section className="border-b border-line py-16 text-center md:py-24">
        <Page>
        <div className="mx-auto max-w-4xl">
          <h1 className="sr-only">{t(locale, "home.heading")}</h1>
          <p className="label-caps mb-6 text-muted">{t(locale, "home.eyebrow")}</p>
          <p className="mx-auto max-w-2xl text-lg leading-relaxed text-muted">{t(locale, "home.lead")}</p>
        </div>
        </Page>
      </section>

      {/* Signed-in only: fetched client-side with the viewer's token */}
      <FollowingFeed locale={locale} />

      {/* Popular coffees */}
      <Section
        locale={locale}
        id="popular"
        title={t(locale, "home.popular")}
        subtitle={t(locale, "home.popularSub")}
        href="/coffees"
      >
        {home === null ? (
          <Unavailable locale={locale} />
        ) : home.popularCoffees.length > 0 ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {home.popularCoffees.map((c, i) => (
              <CoffeeCard key={c.id} coffee={c} locale={locale} imageLoading={cardImageLoading(i)} />
            ))}
          </div>
        ) : (
          <p className="text-muted">{t(locale, "coffees.empty")}</p>
        )}
      </Section>

      {/* Featured shops */}
      <Section
        locale={locale}
        id="shops"
        title={t(locale, "home.shops")}
        subtitle={t(locale, "home.shopsSub")}
        href="/shops"
        tinted
      >
        {home === null ? (
          <Unavailable locale={locale} />
        ) : home.shops.nodes.length > 0 ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {home.shops.nodes.map((s) => (
              <ShopCard key={s.id} shop={s} locale={locale} headingLevel="h3" />
            ))}
          </div>
        ) : (
          <p className="text-muted">{t(locale, "shops.empty")}</p>
        )}
      </Section>

      {/* Why */}
      <section className="py-20">
        <Page>
          <SectionTitle className="mb-12 text-center">{t(locale, "home.whyTitle")}</SectionTitle>
          <div className="grid gap-8 md:grid-cols-3">
            {why.map((f, i) => (
              <Card key={f.title} className="p-8">
                <span aria-hidden className="label-caps mb-4 block text-muted">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mb-3 text-lg font-semibold text-ink">{f.title}</h3>
                <p className="text-muted">{f.body}</p>
              </Card>
            ))}
          </div>
        </Page>
      </section>
    </div>
  );
}

function Section({
  locale,
  id,
  title,
  subtitle,
  href,
  tinted,
  children,
}: {
  locale: Locale;
  id: string;
  title: string;
  subtitle: string;
  href: string;
  tinted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={`py-16 ${tinted ? "border-y border-line" : ""}`}>
      <Page>
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <SectionTitle id={id}>
              {title}
            </SectionTitle>
            <p className="mt-1 text-muted">{subtitle}</p>
          </div>
          <Link href={href} className="shrink-0 text-sm font-medium text-ink underline-offset-4 hover:underline">
            {t(locale, "home.seeAll")}
          </Link>
        </div>
        {children}
      </Page>
    </section>
  );
}

function Unavailable({ locale }: { locale: Locale }) {
  return (
    <Card as="p" role="status" className="p-8 text-center text-muted">
      {t(locale, "home.unavailable")}
    </Card>
  );
}
