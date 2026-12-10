import type { Metadata, Viewport } from "next";
import { Inter_Tight } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { WelcomeNotice } from "@/components/auth/WelcomeNotice";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { LocaleMessages } from "@/components/i18n/LocaleMessages";
import { pageTitle } from "@/lib/brand";
import { t } from "@/lib/i18n/dict";
import { getLocale } from "@/lib/i18n/server";
import { REQUEST_SEARCH_HEADER } from "@/lib/navMenu";
import { headers } from "next/headers";
import { buttonClass } from "@/lib/ui";
import { siteBase } from "@/lib/sitemap";

// Body text uses the system stack (Tailwind's font-sans); Geist / Geist Mono were loaded but never mapped, so
// they were dropped in #234. The only web font is the wordmark's.
// The wordmark's heavy italic grotesque (#110); self-hosted by next/font, so the CSP needs no font host.
const wordmarkFont = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin"],
  weight: ["800"],
  style: ["italic"],
});

// The fallback description for pages without their own follows the reader's language (#550).
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    // File-convention images (apple-icon, icon) resolve against the public origin, not localhost (#758).
    metadataBase: new URL(siteBase(process.env.SITE_URL) + "/"),
    title: {
      default: pageTitle(),
      template: pageTitle("%s"),
    },
    description: t(locale, "site.description"),
    keywords: t(locale, "site.keywords"),
  };
}

// Browser chrome (mobile address bar, task switcher) in the page's white, light only (#758).
export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  // The query string for the header's no-JavaScript links (#719); set by proxy.ts.
  const search = (await headers()).get(REQUEST_SEARCH_HEADER) ?? "";
  return (
    <html lang={locale} data-scroll-behavior="smooth">
      <body className={`${wordmarkFont.variable} flex min-h-screen flex-col font-sans`}>
        {/* First focusable element: lets keyboard / screen-reader users jump past the header. */}
        <a
          href="#main"
          className={buttonClass({ className: "sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[1000]" })}
        >
          {t(locale, "a11y.skipToMain")}
        </a>
        {/* Client components read the active locale's messages from here, one language per visitor (#697). */}
        <LocaleMessages locale={locale}>
        <AuthProvider>
          <SiteHeader locale={locale} search={search} />
          {/* The page's only main landmark (pages render a div); tabIndex lets the skip link move focus here. */}
          <WelcomeNotice locale={locale} />
          <main id="main" tabIndex={-1} className="flex-1">
            {children}
          </main>
          <SiteFooter locale={locale} />
        </AuthProvider>
        </LocaleMessages>
      </body>
    </html>
  );
}
