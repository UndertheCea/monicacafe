"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, type Ref, useLayoutEffect, useRef } from "react";
import { headerSearchValue, searchHref } from "@/lib/coffeeQuery";
import { t, type Locale } from "@/lib/i18n/core";
import { Input } from "@/components/ui";
import { confirmLeave } from "@/components/dashboard/useSellerSession";

/**
 * Header search: a plain GET form to /coffees (works without JavaScript). With
 * JavaScript it navigates client-side and drops a blank `?q=`. Prefilled with
 * the current search on /coffees. Shown in the header's search panel
 * (SearchToggle).
 */
export function HeaderSearch({
  locale,
  onDone,
}: {
  locale: Locale;
  /** Called after a search is submitted (the search panel closes). */
  onDone?: () => void;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const current = headerSearchValue(pathname, params);
  // Back / Forward that changes only ?q= updates the field in place: remounting it (a `key`) dropped
  // focus while the panel stayed open (Session 148).
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const q = form.current?.elements.namedItem("q");
    if (q instanceof HTMLInputElement && q.value !== current) q.value = current;
  }, [current]);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new FormData(e.currentTarget).get("q");
    const href = searchHref(typeof q === "string" ? q : undefined);
    // router.push passes the link guard by, so ask here; staying keeps the panel and the typed text (#1019).
    if (!confirmLeave(href)) return;
    router.push(href);
    onDone?.();
  }

  return (
    <HeaderSearchForm locale={locale} defaultValue={current} onSubmit={submit} formRef={form} />
  );
}

/** The bare form; also the Suspense fallback while search params are read. */
export function HeaderSearchForm({
  locale,
  defaultValue = "",
  onSubmit,
  formRef,
}: {
  locale: Locale;
  defaultValue?: string;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  formRef?: Ref<HTMLFormElement>;
}) {
  return (
    <form ref={formRef} role="search" method="get" action="/coffees" onSubmit={onSubmit} className="block w-full">
      <div className="relative">
        <label className="block">
          <span className="sr-only">{t(locale, "nav.search")}</span>
          <Input
            search
            type="search"
            name="q"
            defaultValue={defaultValue}
            placeholder={t(locale, "nav.searchPlaceholder")}
            className="pr-12"
          />
        </label>
        <button
          type="submit"
          aria-label={t(locale, "nav.searchSubmit")}
          className="absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:text-ink"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
            <circle cx="8.5" cy="8.5" r="5.25" />
            <path d="M12.5 12.5 17 17" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </form>
  );
}
