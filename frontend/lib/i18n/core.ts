// Locale helpers and `t()` without any messages (#697). Messages are registered per locale:
// - the server and tests import `./dict.ts`, which registers both locales;
// - in the browser, the root layout renders one of components/i18n/{ZhTW,En}Messages.tsx, whose module registers
//   only the active locale, so each visitor downloads one language. Client components therefore import from
//   here, never from `./dict.ts` (tests/i18nBundle.test.mjs checks this).
import type { MessageKey, Messages } from "./messages.zh-TW.ts";

export type { MessageKey, Messages };

export const LOCALES = ["zh-TW", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "zh-TW";
export const LOCALE_COOKIE = "locale";

const registry: Partial<Record<Locale, Messages>> = {};

/** Make `locale`'s messages available to `t()`. Called once per locale at module load. */
export function registerMessages(locale: Locale, messages: Messages): void {
  registry[locale] = messages;
  waiting[locale]?.resolve();
}

const waiting: Partial<Record<Locale, { promise: Promise<void>; resolve: () => void }>> = {};

/** Resolves once `locale`'s messages are registered. The same promise each time, as React's `use()` needs. */
export function whenRegistered(locale: Locale): Promise<void> {
  let w = waiting[locale];
  if (!w) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    w = waiting[locale] = { promise, resolve };
    if (registry[locale]) resolve();
  }
  return w.promise;
}

/** The messages registered for `locale`, if any. */
export function messagesFor(locale: Locale): Messages | undefined {
  return registry[locale];
}

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** Translate `key` for `locale`, interpolating `{name}` placeholders. */
export function t(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  // The default locale, then any registered one, then the key itself: a component rendered outside the
  // layout's messages provider shows something readable rather than throwing.
  const msg =
    registry[locale]?.[key] ??
    registry[DEFAULT_LOCALE]?.[key] ??
    LOCALES.map((l) => registry[l]?.[key]).find((m) => m !== undefined) ??
    key;
  if (!vars) return msg;
  return msg.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? String(vars[name]) : m,
  );
}

/** Locale from `<html lang>` (set by the root layout), for client components with no locale prop. */
export function localeFromLang(lang: string | null | undefined): Locale {
  return isLocale(lang) ? lang : DEFAULT_LOCALE;
}

/** Pick the zh or en variant of a bilingual DB field. */
export function pick(locale: Locale, zh: string, en: string): string {
  return locale === "en" ? en : zh;
}

/**
 * Locale from a `document.cookie` string (the `locale` cookie, as getLocale reads it on the server), for
 * app/global-error.tsx: the root layout crashed, so there is no `<html lang>` to read (#759).
 */
export function localeFromCookie(cookie: string | null | undefined): Locale {
  for (const part of (cookie ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== LOCALE_COOKIE) continue;
    let v = part.slice(eq + 1).trim();
    try {
      v = decodeURIComponent(v);
    } catch {
      // A malformed escape: compared as it is.
    }
    return isLocale(v) ? v : DEFAULT_LOCALE;
  }
  return DEFAULT_LOCALE;
}
