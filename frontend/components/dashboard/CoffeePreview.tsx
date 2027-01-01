"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { CoffeeDetailView } from "@/components/coffees/CoffeeDetailView";
import { COFFEE, isUUID, type CoffeeDetail } from "@/lib/api";
import { coffeeIsPublic } from "@/lib/comments";
import { canManageCoffee, previewBannerKey } from "@/lib/dashboard/preview";
import { t, type Locale } from "@/lib/i18n/core";
import { nextLoadKey } from "@/lib/retry";
import { PageTitle } from "@/components/ui";
import { LoginNeeded, LoadFailed, Notice } from "./ui";

type Load = { state: "loading" } | { state: "missing" } | { state: "error" } | { state: "ready"; coffee: CoffeeDetail };

/**
 * Client-rendered preview of a coffee page with the seller's token (#8 default:
 * drafts stay dashboard-only, so public /coffees/[id] keeps 404ing for drafts).
 */
export function CoffeePreview({ coffeeId, locale }: { coffeeId: string; locale: Locale }) {
  const { status, user, request } = useAuth();
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const [attempt, setAttempt] = useState(0); // bumped by "Try again" (#452)
  useEffect(() => {
    if (status !== "authenticated") return;
    if (!isUUID(coffeeId)) return; // rendered as "missing" below
    let live = true;
    request(COFFEE, { id: coffeeId })
      .then((r) => live && setLoad(r.coffee ? { state: "ready", coffee: r.coffee } : { state: "missing" }))
      .catch(() => live && setLoad({ state: "error" }));
    return () => {
      live = false;
    };
  }, [status, coffeeId, request, attempt]);

  const next = `/dashboard/coffees/${coffeeId}/preview`;
  // Until the coffee's own page (with its h1) shows, the page keeps a title of its own (#716).
  const titled = (body: ReactNode) => (
    <>
      <PageTitle className="mt-6 mb-4">{t(locale, "preview.title")}</PageTitle>
      {body}
    </>
  );
  if (status === "loading") return titled(<Notice>{t(locale, "dash.loading")}</Notice>);
  if (status === "anonymous") return titled(<LoginNeeded locale={locale} next={next} />);
  if (!isUUID(coffeeId)) return titled(<Notice>{t(locale, "cf.notYours")}</Notice>);
  if (load.state === "loading") return titled(<Notice>{t(locale, "dash.loading")}</Notice>);
  if (load.state === "error") {
    const retry = () => {
      setLoad({ state: "loading" });
      setAttempt(nextLoadKey);
    };
    return titled(<LoadFailed locale={locale} onRetry={retry} />);
  }
  if (load.state === "missing" || !canManageCoffee(load.coffee.shop.id, user)) {
    return titled(<Notice>{t(locale, "cf.notYours")}</Notice>);
  }

  const coffee = load.coffee;
  const isPublic = coffeeIsPublic(coffee);
  return (
    <>
      <div
        role="status"
        className={
          isPublic
            ? "mt-4 rounded-box bg-paper px-4 py-3 text-sm text-ink ring-1 ring-line"
            : "mt-4 rounded-box bg-white px-4 py-3 text-sm font-medium text-ink ring-1 ring-line"
        }
      >
        {t(locale, previewBannerKey(coffee.isPublished, coffee.shop.suspended))}{" "}
        {isPublic && (
          <Link href={`/coffees/${coffee.id}`} className="underline">
            {t(locale, "dash.view")}
          </Link>
        )}
      </div>
      <CoffeeDetailView coffee={coffee} locale={locale} />
    </>
  );
}
