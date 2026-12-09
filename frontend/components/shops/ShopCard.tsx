import Link from "next/link";
import type { ShopSummary } from "@/lib/api";
import { t, type Locale } from "@/lib/i18n/dict";
import { ShopLogo } from "./ShopLogo";
import { Card, Picture } from "@/components/ui";
import { pluralKey } from "@/lib/plural";
import type { CardImageLoading } from "@/lib/cardImage";

export function ShopCard({
  shop,
  locale,
  headingLevel: Heading = "h2",
  imageLoading = "lazy",
}: {
  shop: ShopSummary;
  locale: Locale;
  /** The shop name's heading level: h3 when the card sits under a section heading (home). */
  headingLevel?: "h2" | "h3";
  /** The banner's loading, from cardImageLoading(index) on /shops (#742). */
  imageLoading?: CardImageLoading;
}) {
  return (
    <Card as="article" className="relative flex flex-col overflow-hidden focus-within:ring-2 focus-within:ring-ink">
      {/* No banner: no band at all, the card stays plain white (#112). */}
      {shop.bannerUrl && (
        <div className="relative h-28 border-b border-line">
          <Picture
            src={shop.bannerUrl}
            thumb
            width={640}
            height={112}
            priority={imageLoading === "high"}
            eager={imageLoading === "eager"}
            alt=""
          />
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">
        <ShopLogo name={shop.name} logoUrl={shop.logoUrl} size="md" className={`relative mb-3 ${shop.bannerUrl ? "-mt-10 outline-4 outline-white" : ""}`} />
        <Heading className="text-base font-bold text-ink">
          <Link href={`/shops/${shop.slug}`} className="after:absolute after:inset-0">
            {shop.name}
          </Link>
        </Heading>
        {shop.city && <p className="text-xs text-muted">{shop.city}</p>}
        {shop.description && <p className="mt-2 line-clamp-3 text-sm text-muted">{shop.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-sm">
          <span className="text-muted">
            {shop.coffeeCount > 0
              ? t(locale, pluralKey("shops.coffeesCount", shop.coffeeCount), { n: shop.coffeeCount })
              : t(locale, "shops.cardNoCoffees")}
            {shop.followerCount > 0 && <> · {t(locale, "follow.count", { n: shop.followerCount })}</>}
          </span>
          <span className="font-medium text-ink">{t(locale, "shops.view")} →</span>
        </div>
      </div>
    </Card>
  );
}
