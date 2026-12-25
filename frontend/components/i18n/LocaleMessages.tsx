"use client";

import dynamic from "next/dynamic";
import { use } from "react";
import { messagesFor, whenRegistered, type Locale } from "@/lib/i18n/core";

// One async chunk per locale (#697): a static import of both providers would put both languages in the
// layout's chunk. Next preloads the chunk the server rendered, so hydration doesn't wait on a round trip.
const EnMessages = dynamic(() => import("./EnMessages").then((m) => m.EnMessages));
const ZhTWMessages = dynamic(() => import("./ZhTWMessages").then((m) => m.ZhTWMessages));

/** Holds `children` back until `locale`'s messages are registered, without its own type changing. */
function WhenRegistered({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  if (!messagesFor(locale)) use(whenRegistered(locale));
  return children;
}

/**
 * Gives client components below it the messages for `locale` only; the browser downloads just that language.
 *
 * The per-locale provider is a childless sibling, never the parent of `children`: a parent whose type follows
 * the locale would remount the whole page on a language switch, losing typed input and the in-memory session
 * (#940). Server rendering goes on to siblings while a chunk loads, so `WhenRegistered` makes `children` wait;
 * on a switch the refresh transition keeps the old page on screen meanwhile.
 */
export function LocaleMessages({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return (
    <>
      {locale === "en" ? <EnMessages /> : <ZhTWMessages />}
      <WhenRegistered locale={locale}>{children}</WhenRegistered>
    </>
  );
}
