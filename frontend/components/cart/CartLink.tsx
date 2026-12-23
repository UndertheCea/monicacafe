"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { cartBadgeText, cartLinkLabel } from "@/lib/cart";
import { CART } from "@/lib/cartQueries";
import { getCartSnapshot, getCartVersion, getServerCartSnapshot, setCartSnapshot, setCartSnapshotIfCurrent, shouldRefetchCart, subscribeCart } from "@/lib/cartStore";
import { t, type Locale } from "@/lib/i18n/core";
import { ICON_BUTTON } from "@/lib/ui";

/**
 * The header's cart link (#311): a bag icon with the number of bags in plain
 * type. Only signed-in visitors see it (signed-out visitors make no request
 * for it). The count comes from the shared cart snapshot, which the coffee
 * page and /cart update after every add, change and remove, and which is read
 * again here when the tab comes back (one listener for the whole app, #896).
 */
export function CartLink({ locale }: { locale: Locale }) {
  const { status, request } = useAuth();
  const cart = useSyncExternalStore(subscribeCart, getCartSnapshot, getServerCartSnapshot);
  const authenticated = status === "authenticated";

  useEffect(() => {
    if (!authenticated) {
      setCartSnapshot(null);
      return;
    }
    let live = true;
    const fetchCart = () => {
      const since = getCartVersion(); // an add that lands first must not be overwritten by this older reply (#634)
      request(CART, {}).then(
        (r) => live && setCartSnapshotIfCurrent(r.cart, since),
        () => {}, // The link still works without a count.
      );
    };
    if (!getCartSnapshot()) fetchCart();

    // Another tab may have changed the cart while this one was away (#896).
    let lastAt: number | null = null;
    const refetch = () => {
      const now = Date.now();
      if (!shouldRefetchCart(lastAt, now)) return;
      lastAt = now;
      fetchCart();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refetch();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) refetch();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [authenticated, request]);

  if (!authenticated) return null;
  const count = cart?.itemCount ?? 0;
  const badge = cartBadgeText(count);
  const label = cartLinkLabel(cart ? cart.itemCount : null);
  return (
    <Link
      href="/cart"
      aria-label={t(locale, label.key, label.vars)}
      className={ICON_BUTTON.replace("w-[44px]", "min-w-[44px] gap-1 px-3")}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75">
        <path d="M4.5 7h11l-.8 9.5h-9.4L4.5 7Z" strokeLinejoin="round" />
        <path d="M7.5 9V6.5a2.5 2.5 0 0 1 5 0V9" strokeLinecap="round" />
      </svg>
      {badge && <span className="text-sm font-semibold tabular-nums">{badge}</span>}
    </Link>
  );
}
