// The site navigation drawer's menu (#175; at every width since #185, the
// owner's answer on #177): two levels, like a roaster's shop menu. The header
// is only the menu button, the wordmark and search, so everything the old
// desktop row held lives here. Built from the auth state so the drawer, the
// no-JavaScript /menu page and the tests agree. Imports only lib/auth/token.ts
// (itself loadable), so `npm test` can load it directly.
import { isAuthPath, safeNext } from "./auth/token.ts";

/** Who is looking: signed out, or signed in with or without a shop / admin role. */
export type NavViewer =
  | { signedIn: false }
  | { signedIn: true; role: "BUYER" | "SELLER" | "ADMIN"; hasShop: boolean };

/** A dictionary key for a menu label (keys live in lib/i18n/dict.ts). */
export type NavLabel =
  | "nav.home"
  | "nav.coffees"
  | "nav.shops"
  | "nav.map"
  | "nav.all"
  | "nav.accountSection"
  | "nav.saved"
  | "nav.cart"
  | "nav.following"
  | "nav.settings"
  | "nav.dashboard"
  | "nav.openShop"
  | "nav.admin"
  | "nav.login"
  | "nav.register"
  | "nav.logout";

/** A link, or the sign-out action (a button: it posts, it isn't a page). */
export type NavItem = { label: NavLabel; href: string } | { label: "nav.logout"; action: "logout" };

export interface NavSection {
  /** Small-caps heading. */
  label: NavLabel;
  items: NavItem[];
}

/**
 * The first entry, above the sections and outside them (owner, #331): the
 * wordmark links home too, but a menu should name the way back.
 */
export const NAV_HOME: { label: NavLabel; href: string } = { label: "nav.home", href: "/" };

/** The language switch's row label below the sections (#331), styled like a section heading. */
export const NAV_LANGUAGE_LABEL = "nav.language" as const;

/**
 * The drawer's sections, top to bottom. The language switch goes below them
 * (it's a control, not a page). An account with a shop gets "Seller
 * dashboard"; any other signed-in account gets "Open a shop" (both are
 * /dashboard, which offers to open one when there is none).
 */
export function navMenu(v: NavViewer): NavSection[] {
  const account: NavItem[] = v.signedIn
    ? [
        // Stage 2 cart (#280); checkout comes later.
        { label: "nav.cart", href: "/cart" },
        { label: "nav.saved", href: "/account#saved-coffees" },
        { label: "nav.following", href: "/account#followed-shops" },
        { label: "nav.settings", href: "/account" },
        { label: v.hasShop ? "nav.dashboard" : "nav.openShop", href: "/dashboard" },
        // Moderation screen (#225); the API checks the role again on every call.
        ...(v.role === "ADMIN" ? [{ label: "nav.admin" as const, href: "/admin" }] : []),
        { label: "nav.logout", action: "logout" },
      ]
    : [
        { label: "nav.login", href: "/login" },
        { label: "nav.register", href: "/register" },
      ];
  return [
    { label: "nav.coffees", items: [{ label: "nav.all", href: "/coffees" }] },
    {
      label: "nav.shops",
      items: [
        { label: "nav.all", href: "/shops" },
        { label: "nav.map", href: "/map" },
      ],
    },
    { label: "nav.accountSection", items: account },
  ];
}

/**
 * The login / register link from the page being viewed: `?next=` brings the
 * visitor back after signing in. Not added from the auth pages, /menu or the
 * home page (the default already lands there), nor for anything that isn't a
 * same-site path.
 */
export function authHref(path: "/login" | "/register", from: string | null | undefined): string {
  if (!from || !from.startsWith("/") || from.startsWith("//") || from === "/" || isAuthPath(from)) {
    return path;
  }
  return `${path}?next=${encodeURIComponent(from)}`;
}

/**
 * The login link from a page with a query string (`?page=2`, `?archive=3`):
 * `?next=` keeps the pathname and the search so the visitor lands back on the
 * same page of the list. `search` is `useSearchParams().toString()`, with or
 * without a leading "?". Same-site rules as authHref.
 */
export function loginHrefFrom(pathname: string, search: string | null | undefined): string {
  return authHref("/login", pageWithQuery(pathname, search));
}

/**
 * The current page as a path plus its query (`/coffees?q=x&page=2`), with no
 * trailing "?" when there is none. `search` as for loginHrefFrom. The drawer
 * passes it as the page sign-in returns to (#538), so a filtered or paged
 * list comes back as it was.
 */
export function pageWithQuery(pathname: string, search: string | null | undefined): string {
  const q = (search ?? "").replace(/^\?/, "");
  return q ? `${pathname}?${q}` : pathname;
}

/**
 * Request header the proxy sets to the page's query string (#719), so the header's
 * server-rendered (no-JavaScript) links carry it even when the useSearchParams
 * boundary streams in a hidden chunk that only JavaScript reveals.
 */
export const REQUEST_SEARCH_HEADER = "x-mc-search";

/**
 * The header's no-JavaScript menu link (#416): `/menu?from=<path + query>`, so
 * /menu can send the language switch and sign-in back to the page the visitor
 * was on. Plain `/menu` from the home page, from /menu itself, or for anything
 * that isn't a same-site path. `search` as for loginHrefFrom.
 */
export function menuHref(pathname: string, search?: string | null): string {
  const from = pageWithQuery(pathname, search);
  if (!pathname.startsWith("/") || pathname.startsWith("//") || from === "/" || pathname === "/menu") return "/menu";
  return `/menu?from=${encodeURIComponent(from)}`;
}

/**
 * The page /menu was opened from (its `?from=`), checked like any `?next=`
 * (same-site, not /api, not /menu); null when there is none worth returning to.
 */
export function menuFrom(raw: string | string[] | undefined): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!v) return null;
  // /login and /register may come back (the language switch returns there);
  // authHref keeps them out of a sign-in link's ?next= (#463).
  const safe = safeNext(v, "", true);
  if (!safe || safe.split(/[?#]/, 1)[0] === "/menu") return null;
  return safe;
}

/**
 * Where /menu's language switch returns (#941): the page it was opened from, else the home page, whose
 * menu link is a plain `/menu` (menuHref), as is a direct visit.
 */
export function menuReturnTo(raw: string | string[] | undefined): string {
  return menuFrom(raw) ?? "/";
}

/**
 * Whether a "log in to comment / save" prompt shows (#424): until the visitor is
 * known to be signed in. Without JavaScript the auth status never leaves
 * "loading", so loading shows the link too, like "anonymous".
 */
export function showSignInLink(status: "loading" | "anonymous" | "authenticated"): boolean {
  return status !== "authenticated";
}

/**
 * Whether a menu link points at the page being shown (#709, for `aria-current="page"`): the path matches
 * exactly, ignoring the query string and a trailing slash. A link with a `#fragment` points inside a page
 * rather than at it, so it never counts.
 */
export function isCurrentPage(href: string, pathname: string | null | undefined): boolean {
  if (!pathname || href.includes("#")) return false;
  const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p) || "/";
  return norm(href.split("?", 1)[0]) === norm(pathname.split("?", 1)[0]);
}

/**
 * Whether a click is a plain left click (#776). Ctrl / Cmd / Shift / Alt or a non-primary button open the link
 * elsewhere (new tab, window, download), so the page, and the drawer over it, stay as they are.
 */
export function isPlainLeftClick(e: { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
}
