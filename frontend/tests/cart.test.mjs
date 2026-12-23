// Cart helpers (lib/cart.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { t } from "../lib/i18n/dict.ts";
import {
  MAX_CART_QUANTITY,
  bagCountKey,
  cartLineName,
  MIN_CART_PRICE_TWD,
  canAddToCart,
  showsCartHint,
  lineQuantityChoices,
  bagsLeft,
  noneLeftKey,
  cartBadgeText,
  cartErrorKey,
  cartLoginHref,
  cartProblem,
  groupByShop,
  inCartFor,
  orphanProblem,
  parseCartChoice,
  quantityChoices,
  shouldReloadCart,
  cartRemoveDone,
  reloadCartAfterRefusal,
  knownLeft,
  shownCart,
} from "../lib/cart.ts";

const shopA = { slug: "a", name: "A 烘焙" };
const shopB = { slug: "b", name: "B Roasters" };
function line(id, shop, total, available = true) {
  return {
    id, quantity: 1, priceTwd: total, addedPriceTwd: total, priceChanged: false, available, lineTotalTwd: total,
    variant: { id: "v" + id, grind: "WHOLE_BEAN", weightG: 200, stock: 5, isAvailable: available },
    coffee: shop ? { id: "c" + id, name: "Coffee " + id, shop } : null,
  };
}

test("groupByShop keeps first-seen shop order, sums only buyable lines, puts gone coffees last", () => {
  const groups = groupByShop([
    line("1", shopA, 450),
    line("2", null, 300, false),
    line("3", shopB, 600),
    line("4", shopA, 500, false),
    line("5", shopA, 380),
  ]);
  assert.deepEqual(groups.map((g) => g.shop?.slug ?? null), ["a", "b", null]);
  assert.deepEqual(groups.map((g) => g.lines.map((l) => l.id)), [["1", "4", "5"], ["3"], ["2"]]);
  assert.deepEqual(groups.map((g) => g.subtotalTwd), [830, 600, 0]);
  assert.deepEqual(groupByShop([]), []);
});

test("quantityChoices offers 1..min(stock, 20) minus what's in the cart, never hides the current value", () => {
  const cases = [
    [[5], [1, 2, 3, 4, 5]],
    [[0], []],
    [[-2], []],
    [[100], Array.from({ length: MAX_CART_QUANTITY }, (_, i) => i + 1)],
    [[5, 3], [1, 2]],
    [[5, 5], []],
    [[2, 0, 4], [1, 2, 3, 4]],
    [[0, 0, 1], [1]],
  ];
  for (const [args, want] of cases) assert.deepEqual(quantityChoices(...args), want, JSON.stringify(args));
});

test("cartErrorKey maps API errors to messages", () => {
  assert.equal(cartErrorKey("LIMIT_REACHED", "cart"), "cart.error.full");
  assert.equal(cartErrorKey("BAD_USER_INPUT", "quantity"), "cart.error.quantity");
  assert.equal(cartErrorKey("BAD_USER_INPUT", "variantId"), "cart.error.unavailable");
  assert.equal(cartErrorKey("NOT_FOUND"), "cart.error.unavailable");
  assert.equal(cartErrorKey("BAD_USER_INPUT", "expectedPriceTwd"), "cart.error.priceMoved");
  assert.equal(shouldReloadCart("BAD_USER_INPUT"), true); // so the newer price shows
  assert.equal(cartErrorKey("INTERNAL_SERVER_ERROR"), "cart.error.generic");
});

test("cartProblem says how many more fit (add) or the most a line holds (set), never 'only N left'", () => {
  const cases = [
    // Stock 100, 18 in the cart: 2 more fit under the 20-bag cap (#375).
    { in: ["BAD_USER_INPUT", "quantity", 2, "add"], want: { key: "cart.error.moreAllowed", vars: { n: 2 } } },
    { in: ["BAD_USER_INPUT", "quantity", 0, "add"], want: { key: "cart.error.noMore" } },
    { in: ["BAD_USER_INPUT", "quantity", 3, "set"], want: { key: "cart.error.atMost", vars: { n: 3 } } },
    { in: ["BAD_USER_INPUT", "quantity", 0, "set"], want: { key: "cart.error.soldOut" } },
    { in: ["BAD_USER_INPUT", "quantity", undefined, "add"], want: { key: "cart.error.quantity" } },
    { in: ["BAD_USER_INPUT", "variantId", 2, "add"], want: { key: "cart.error.unavailable" } },
    { in: ["OWN_SHOP", undefined, undefined, "add"], want: { key: "cart.error.ownShop" } },
    { in: ["LIMIT_REACHED", undefined, undefined, "add"], want: { key: "cart.error.full" } },
  ];
  for (const c of cases) assert.deepEqual(cartProblem(...c.in), c.want, JSON.stringify(c.in));
});

test("inCartFor sums the lines of one option", () => {
  const items = [line("1", shopA, 450), { ...line("2", shopA, 450), quantity: 3 }];
  assert.equal(inCartFor(items, "v1"), 1);
  assert.equal(inCartFor(items, "v2"), 3);
  assert.equal(inCartFor(items, "nope"), 0);
});

test("bagsLeft is stock (max 20) minus the cart, lowered by what the server reported", () => {
  const cases = [
    { in: [10, 0], want: 10 },
    { in: [10, 4], want: 6 },
    { in: [60, 0], want: 20 },
    { in: [60, 5], want: 15 },
    { in: [3, 5], want: 0 },
    { in: [10, 0, 2], want: 2 },
    { in: [10, 0, 50], want: 10 },
    { in: [10, 0, 0], want: 0 },
    { in: [-1, 0], want: 0 },
  ];
  for (const c of cases) assert.equal(bagsLeft(...c.in), c.want, JSON.stringify(c.in));
});

test("cartBadgeText", () => {
  assert.equal(cartBadgeText(0), "");
  assert.equal(cartBadgeText(7), "7");
  assert.equal(cartBadgeText(99), "99");
  assert.equal(cartBadgeText(100), "99+");
  assert.equal(cartBadgeText(Number.NaN), "");
});

test("cartLoginHref keeps option and quantity in ?next= and the result stays a safe path", async () => {
  const { safeNext } = await import("../lib/auth/token.ts");
  const href = cartLoginHref("/coffees/abc", "v-1", 3);
  const next = new URL(href, "http://x").searchParams.get("next");
  assert.equal(next, "/coffees/abc?option=v-1&qty=3");
  assert.equal(safeNext(next), "/coffees/abc?option=v-1&qty=3");
});

test("parseCartChoice accepts known options and 1-20 only", () => {
  const ids = ["a", "b"];
  const cases = [
    { in: "?option=b&qty=4", want: { variantId: "b", quantity: 4 } },
    { in: "option=a", want: { variantId: "a" } },
    { in: "?option=zzz&qty=2", want: { quantity: 2 } },
    { in: "?qty=0", want: {} },
    { in: "?qty=21", want: {} },
    { in: "?qty=2.5", want: {} },
    { in: "?qty=-1", want: {} },
    { in: "?qty=abc&option=", want: {} },
    { in: "", want: {} },
    { in: "?qty=20", want: { quantity: 20 } },
  ];
  for (const c of cases) assert.deepEqual(parseCartChoice(c.in, ids), c.want, c.in);
});

test("canAddToCart: on sale, in stock and at least NT$1", () => {
  const ok = { isAvailable: true, stock: 3, priceTwd: 450 };
  const cases = [
    [ok, true],
    [{ ...ok, priceTwd: MIN_CART_PRICE_TWD }, true],
    [{ ...ok, priceTwd: 0 }, false],
    [{ ...ok, stock: 0 }, false],
    [{ ...ok, isAvailable: false }, false],
  ];
  for (const [v, want] of cases) assert.equal(canAddToCart(v), want, JSON.stringify(v));
});

test("lineQuantityChoices: an unbuyable line can only be lowered", () => {
  const mk = (available, stock, quantity) => ({ available, quantity, variant: { stock } });
  const cases = [
    [mk(true, 5, 2), [1, 2, 3, 4, 5]],
    [mk(true, 1, 3), [1, 2, 3]],
    [mk(false, 5, 2), [1, 2]],
    [mk(false, 0, 3), [1, 2, 3]],
  ];
  for (const [l, want] of cases) assert.deepEqual(lineQuantityChoices(l), want);
});

test("shouldReloadCart: only when the line changed or went away", () => {
  const cases = [
    ["BAD_USER_INPUT", true],
    ["NOT_FOUND", true],
    ["RATE_LIMITED", false],
    ["LIMIT_REACHED", false],
    ["OWN_SHOP", false],
    ["INTERNAL", false],
    ["", false],
  ];
  for (const [code, want] of cases) assert.equal(shouldReloadCart(code), want, code);
});

test("bagCountKey: one bag is singular, everything else plural", () => {
  const cases = [
    ["cart.itemCount", 1, "cart.itemCount.one"],
    ["cart.itemCount", 0, "cart.itemCount.other"],
    ["cart.itemCount", 2, "cart.itemCount.other"],
    ["nav.cartCount", 1, "nav.cartCount.one"],
    ["nav.cartCount", 12, "nav.cartCount.other"],
  ];
  for (const [base, n, want] of cases) assert.equal(bagCountKey(base, n), want);
  assert.equal(t("en", bagCountKey("cart.itemCount", 1), { n: 1 }), "1 bag");
  assert.equal(t("en", bagCountKey("nav.cartCount", 3), { n: 3 }), "Cart, 3 bags");
});

test("the header and the cart count the same unit in both languages (#513)", () => {
  const cases = [
    // locale, n, unit both strings must end with
    ["zh-TW", 1, "1 包"],
    ["zh-TW", 3, "3 包"],
    ["en", 1, "1 bag"],
    ["en", 3, "3 bags"],
  ];
  for (const [locale, n, unit] of cases) {
    for (const base of ["cart.itemCount", "nav.cartCount"]) {
      const s = t(locale, bagCountKey(base, n), { n });
      assert.ok(s.endsWith(unit), `${locale} ${base} ${n}: ${s}`);
    }
  }
});

test("cartLineName: the coffee's name and option, else grind and weight", () => {
  const variant = { weightG: 200 };
  const cases = [
    [{ coffee: { name: "Yirgacheffe" }, variant }, "Whole bean", "Yirgacheffe · Whole bean · 200 g"],
    [{ coffee: null, variant }, "Whole bean", "Whole bean · 200 g"],
  ];
  for (const [l, grind, want] of cases) assert.equal(cartLineName(l, grind), want);
  // Two options of one coffee must not share a name (#569).
  const coffee = { name: "Guji" };
  const a = cartLineName({ coffee, variant: { weightG: 250 } }, "Whole bean");
  const b = cartLineName({ coffee, variant: { weightG: 500 } }, "Ground");
  const c = cartLineName({ coffee, variant: { weightG: 500 } }, "Whole bean");
  assert.equal(new Set([a, b, c]).size, 3);
});

test("orphanProblem", () => {
  const p = { key: "cart.error.gone" };
  const lines = [line("1", shopA, 100), line("2", shopA, 200)];
  assert.equal(orphanProblem(null, lines), null);
  assert.equal(orphanProblem({ line: "1", p }, lines), null);
  assert.equal(orphanProblem({ line: "9", p }, lines), p);
  assert.equal(orphanProblem({ line: "9", p }, []), p);
});

test("showsCartHint: only beside a form with something to add (#491)", () => {
  const ok = { isAvailable: true, stock: 3, priceTwd: 450 };
  const soldOut = { ...ok, stock: 0 };
  assert.equal(showsCartHint(true, [ok]), true);
  assert.equal(showsCartHint(true, [soldOut, ok]), true);
  assert.equal(showsCartHint(true, [soldOut]), false);
  assert.equal(showsCartHint(true, [{ ...ok, priceTwd: 0 }, { ...ok, isAvailable: false }]), false);
  assert.equal(showsCartHint(true, []), false);
  assert.equal(showsCartHint(false, [ok]), false); // the seller's draft preview
});

test("cartLinkLabel never says 0 bags before the count is known", async () => {
  const { cartLinkLabel } = await import("../lib/cart.ts");
  const cases = [
    { n: null, en: "Cart", zh: "購物車" },
    { n: 0, en: "Cart, 0 bags", zh: "購物車，0 包" },
    { n: 1, en: "Cart, 1 bag", zh: "購物車，1 包" },
    { n: 7, en: "Cart, 7 bags", zh: "購物車，7 包" },
  ];
  for (const c of cases) {
    const l = cartLinkLabel(c.n);
    assert.equal(t("en", l.key, l.vars), c.en);
    assert.equal(t("zh-TW", l.key, l.vars), c.zh);
  }
});

test("noneLeftKey says sold out unless the cart holds the option (#633)", () => {
  assert.equal(noneLeftKey(0), "cart.error.soldOut");
  assert.equal(noneLeftKey(2), "cart.allInCart");
});

test("cartRemoveDone: a line already gone is removed, nothing else is (#818)", () => {
  const cases = [
    ["NOT_FOUND", true], // removed in another tab or by the expiry sweep
    ["BAD_USER_INPUT", false],
    ["RATE_LIMITED", false],
    ["UNAUTHENTICATED", false],
    ["INTERNAL_SERVER_ERROR", false],
  ];
  for (const [code, want] of cases) assert.equal(cartRemoveDone(code), want, code);
});

function fakeSnapshot() {
  const s = { version: 3, stored: [] };
  s.getCartVersion = () => s.version;
  s.setCartSnapshotIfCurrent = (cart, since) => since === s.version && s.stored.push(cart) > 0;
  return s;
}

test("reloadCartAfterRefusal: a stale cart is read again and stored (#884)", async () => {
  for (const code of ["BAD_USER_INPUT", "NOT_FOUND"]) {
    const s = fakeSnapshot();
    const fresh = { items: [], subtotalTwd: 0, itemCount: 0 };
    await reloadCartAfterRefusal(code, async () => fresh, s);
    assert.deepEqual(s.stored, [fresh], code);
  }
});

test("reloadCartAfterRefusal: other refusals don't ask the server (#884)", async () => {
  for (const code of ["RATE_LIMITED", "UNAVAILABLE", "OWN_SHOP", "LIMIT_REACHED", "INTERNAL_SERVER_ERROR"]) {
    const s = fakeSnapshot();
    let calls = 0;
    await reloadCartAfterRefusal(code, async () => void calls++, s);
    assert.equal(calls, 0, code);
    assert.deepEqual(s.stored, [], code);
  }
});

test("reloadCartAfterRefusal: a failed reload is ignored (#884)", async () => {
  const s = fakeSnapshot();
  await reloadCartAfterRefusal("BAD_USER_INPUT", () => Promise.reject(new Error("offline")), s);
  assert.deepEqual(s.stored, []);
});

test("reloadCartAfterRefusal: a cart written during the reload wins (#884, #634)", async () => {
  const s = fakeSnapshot();
  await reloadCartAfterRefusal("BAD_USER_INPUT", async () => (s.version++, { items: [] }), s);
  assert.deepEqual(s.stored, []);
});

test("knownLeft forgets the server's number once the cart's bags change (#896)", () => {
  const cases = [
    { name: "nothing reported", known: undefined, inCart: 0, want: undefined },
    { name: "cart unchanged", known: { left: 0, inCart: 2 }, inCart: 2, want: 0 },
    { name: "line removed in another tab", known: { left: 0, inCart: 2 }, inCart: 0, want: undefined },
  ];
  for (const c of cases) assert.equal(knownLeft(c.known, c.inCart), c.want, c.name);
});

test("shownCart: /cart follows the shared snapshot unless a write is in flight (#898)", () => {
  const local = { itemCount: 2 };
  const shared = { itemCount: 0 };
  const cases = [
    { name: "no snapshot yet", shared: null, writing: false, want: local },
    { name: "read again when the tab came back", shared, writing: false, want: shared },
    { name: "write in flight keeps the page's copy", shared, writing: true, want: local },
  ];
  for (const c of cases) assert.equal(shownCart(local, c.shared, c.writing), c.want, c.name);
});

test("shownCart: a write freezes the cart on screen, not the page's older copy (#900)", () => {
  const stale = { itemCount: 1 }; // loaded before another tab added a coffee
  const fresh = { itemCount: 2 }; // read again when the tab came back
  const onScreen = shownCart(stale, fresh, false);
  assert.equal(onScreen, fresh);
  // CartView stores onScreen as its own copy when the write starts, so the frozen view keeps the new line.
  assert.equal(shownCart(onScreen, fresh, true), fresh);
  assert.notEqual(shownCart(stale, fresh, true), fresh, "without the freeze the write would show the stale copy");
});
