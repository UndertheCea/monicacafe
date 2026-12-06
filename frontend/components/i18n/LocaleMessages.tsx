"use client";

import dynamic from "next/dynamic";
import type { Locale } from "@/lib/i18n/core";

// One async chunk per locale (#697): a static import of both providers would put both languages in the
// layout's chunk. Next preloads the chunk the server rendered, so hydration doesn't wait on a round trip.
const EnMessages = dynamic(() => import("./EnMessages").then((m) => m.EnMessages));
const ZhTWMessages = dynamic(() => import("./ZhTWMessages").then((m) => m.ZhTWMessages));

/** Gives client components below it the messages for `locale` only; the browser downloads just that language. */
export function LocaleMessages({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return locale === "en" ? <EnMessages>{children}</EnMessages> : <ZhTWMessages>{children}</ZhTWMessages>;
}
