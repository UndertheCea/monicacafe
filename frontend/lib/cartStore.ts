// The signed-in buyer's cart as this tab last saw it, shared by the header's
// cart link, the coffee page's picker and /cart (#311). Whoever reads or
// changes the cart calls setCartSnapshot(); everyone subscribed re-renders.
// Not persisted and per tab: the server stays the source of truth.
import type { CartData } from "./cart";

let snapshot: CartData | null = null;
let version = 0; // bumped by every write, so a slow fetch can tell it was overtaken (#634)
const listeners = new Set<() => void>();

export function setCartSnapshot(cart: CartData | null): void {
  snapshot = cart;
  version++;
  for (const l of listeners) l();
}

/** The write count now; take it before a fetch and hand it to setCartSnapshotIfCurrent() with the reply (#634). */
export const getCartVersion = (): number => version;

/** Stores a fetched cart only if nothing wrote the snapshot since `since` was read: the snapshot only moves forward (#634). */
export function setCartSnapshotIfCurrent(cart: CartData | null, since: number): boolean {
  if (since !== version) return false;
  setCartSnapshot(cart);
  return true;
}

/** The least time between two refetches made because the tab came back (#896). */
export const CART_REFETCH_GAP_MS = 2000;

/** Whether a tab that came back reads the cart again: not if it did so a moment ago (`lastAt`, null for never). */
export const shouldRefetchCart = (lastAt: number | null, now: number): boolean =>
  lastAt === null || now - lastAt >= CART_REFETCH_GAP_MS;

export function subscribeCart(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getCartSnapshot = (): CartData | null => snapshot;
export const getServerCartSnapshot = (): CartData | null => null;

/**
 * Drops the snapshot when a different user replaces the signed-in one (the
 * session remount key changed, #436): another tab signing in as someone else
 * only sends "login", so the header and the coffee-page picker would
 * otherwise keep counting the previous user's bags.
 */
export function forgetCartOnUserSwitch(prevKey: number, nextKey: number): void {
  if (prevKey !== nextKey && snapshot !== null) setCartSnapshot(null);
}
