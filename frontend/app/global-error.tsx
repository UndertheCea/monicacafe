"use client";

import "./globals.css";
import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, localeFromCookie, t } from "@/lib/i18n/core";
import { LocaleMessages } from "@/components/i18n/LocaleMessages";
import { Page } from "@/components/Page";
import { Button } from "@/components/ui";

const noSubscribe = () => () => {};

/**
 * Error boundary for the root layout itself (#759). app/error.tsx only covers pages below the layout; when
 * the layout throws, Next replaces the whole document with this, so it renders its own <html> / <body>,
 * styles and messages. The locale comes from the `locale` cookie (there is no layout `<html lang>`); the
 * server snapshot is the default, so hydration matches and the visitor's language applies right after.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = useSyncExternalStore(noSubscribe, () => localeFromCookie(document.cookie), () => DEFAULT_LOCALE);
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang={locale}>
      <body className="flex min-h-screen flex-col font-sans">
        <LocaleMessages locale={locale}>
          <main id="main" tabIndex={-1} className="flex-1">
            <Page className="py-24">
              <div className="mx-auto max-w-3xl">
                <div role="alert" className="rounded-box bg-danger/10 p-6 ring-1 ring-danger/30">
                  <h1 className="text-lg font-bold text-danger">{t(locale, "crash.title")}</h1>
                  <p className="mt-2 text-danger">{t(locale, "crash.body")}</p>
                  {error.digest && (
                    <p className="mt-2 font-mono text-xs text-danger">{t(locale, "crash.ref", { digest: error.digest })}</p>
                  )}
                  <div className="mt-4 flex items-center gap-4 text-sm">
                    <Button type="button" onClick={reset} variant="danger">
                      {t(locale, "crash.retry")}
                    </Button>
                    <Link href="/" className="font-medium text-danger hover:underline">
                      {t(locale, "notFound.home")}
                    </Link>
                  </div>
                </div>
              </div>
            </Page>
          </main>
        </LocaleMessages>
      </body>
    </html>
  );
}
