// The shared cart snapshot (lib/cartStore.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetCartOnUserSwitch, getCartSnapshot, getCartVersion, setCartSnapshot, setCartSnapshotIfCurrent, shouldRefetchCart, subscribeCart } from "../lib/cartStore.ts";

const cartOfA = { itemCount: 3, items: [] };

test("forgetCartOnUserSwitch drops the snapshot only when another user takes over", () => {
  const cases = [
    { name: "same user refreshes", prev: 0, next: 0, kept: true },
    { name: "signed out (key kept)", prev: 1, next: 1, kept: true },
    { name: "another tab signed in as someone else", prev: 0, next: 1, kept: false },
    { name: "and again", prev: 4, next: 5, kept: false },
  ];
  for (const c of cases) {
    setCartSnapshot(cartOfA);
    let calls = 0;
    const off = subscribeCart(() => calls++);
    forgetCartOnUserSwitch(c.prev, c.next);
    off();
    assert.equal(getCartSnapshot(), c.kept ? cartOfA : null, c.name);
    assert.equal(calls, c.kept ? 0 : 1, `${c.name}: listeners`);
  }
});

test("forgetCartOnUserSwitch doesn't notify when there is nothing to drop", () => {
  setCartSnapshot(null);
  let calls = 0;
  const off = subscribeCart(() => calls++);
  forgetCartOnUserSwitch(0, 1);
  off();
  assert.equal(calls, 0);
});

test("a fetched cart is dropped when a newer write landed first (#634)", () => {
  const added = { itemCount: 4, items: [] };
  const stale = { itemCount: 3, items: [] };
  setCartSnapshot(null);
  const since = getCartVersion();
  setCartSnapshot(added); // the buyer adds before the first fetch replies
  assert.equal(setCartSnapshotIfCurrent(stale, since), false);
  assert.equal(getCartSnapshot(), added);
  assert.equal(setCartSnapshotIfCurrent(stale, getCartVersion()), true);
  assert.equal(getCartSnapshot(), stale);
});

test("shouldRefetchCart throttles quick tab switching (#896)", () => {
  const cases = [
    { name: "never refetched", lastAt: null, now: 10_000, want: true },
    { name: "same instant (pageshow and visibilitychange)", lastAt: 10_000, now: 10_000, want: false },
    { name: "just under the gap", lastAt: 10_000, now: 11_999, want: false },
    { name: "at the gap", lastAt: 10_000, now: 12_000, want: true },
  ];
  for (const c of cases) assert.equal(shouldRefetchCart(c.lastAt, c.now), c.want, c.name);
});
