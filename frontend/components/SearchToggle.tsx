"use client";

import { usePathname } from "next/navigation";
import { Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { t, type Locale } from "@/lib/i18n/core";
import { HeaderSearch, HeaderSearchForm } from "./HeaderSearch";
import { ICON_BUTTON } from "@/lib/ui";
import { headerSearchValue } from "@/lib/coffeeQuery";
import { returnToSearchIcon } from "@/lib/searchPanel";

/**
 * The header's search icon (#175; every width since #185): it unfolds the
 * search field in a panel under the header. A native <details>, so it opens without
 * JavaScript too; with it, the field is focused on open and the panel closes
 * after a search or a navigation.
 */
export function SearchToggle({ locale, requestSearch }: { locale: Locale; /** The request's query string (#719). */ requestSearch: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }

  // A search or a navigation closes the panel: focus that was in it goes to the icon, as after Esc (#917).
  const panel = useRef<HTMLDivElement>(null);
  // Remembered too, because a remounted or hidden field drops focus before this can look.
  const hadFocus = useRef(false);
  const keepFocus = useCallback(() => {
    const a = document.activeElement;
    const back = returnToSearchIcon({
      inPanel: !!panel.current?.contains(a),
      lost: !a || a === document.body || !a.isConnected,
      hadFocus: hadFocus.current,
    });
    hadFocus.current = false;
    if (back) summary.current?.focus();
  }, []);
  useLayoutEffect(() => keepFocus(), [pathname, keepFocus]);

  return (
    <details
      ref={ref}
      open={open}
      onKeyDown={(e) => {
        // Esc closes the panel and puts focus back on the search icon (#775).
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          e.preventDefault();
          setOpen(false);
          summary.current?.focus();
        }
      }}
      onToggle={(e) => {
        const isOpen = e.currentTarget.open;
        setOpen(isOpen);
        if (isOpen) e.currentTarget.querySelector("input")?.focus();
      }}
    >
      <summary
        ref={summary}
        aria-label={t(locale, "nav.searchOpen")}
        className={`${ICON_BUTTON} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
          <circle cx="8.5" cy="8.5" r="5.25" />
          <path d="M12.5 12.5 17 17" strokeLinecap="round" />
        </svg>
      </summary>
      <div
        ref={panel}
        onFocus={() => (hadFocus.current = true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) hadFocus.current = false;
        }}
        className="absolute inset-x-0 top-full border-b border-line bg-white px-4 py-3"
      >
        <div className="mx-auto max-w-xl">
        {/* Without JavaScript a streamed boundary stays on its fallback, so it is prefilled from the request (#719). */}
        <Suspense fallback={<HeaderSearchForm locale={locale} defaultValue={headerSearchValue(pathname, requestSearch)} />}>
          <HeaderSearch
            locale={locale}
            onDone={() => {
              keepFocus();
              setOpen(false);
            }}
          />
        </Suspense>
        </div>
      </div>
    </details>
  );
}
