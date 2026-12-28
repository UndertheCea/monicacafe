// Cart UI decisions (lib/cartUi.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  addToCartMode,
  cartStatus,
  chosenQuantity,
  focusAfterReload,
  focusTargetAfterRemove,
  noteFor,
  problemAfterPick,
  quantityChanged,
} from "../lib/cartUi.ts";

test("addToCartMode shows the sign-in link until the visitor is known to be signed in", () => {
  assert.equal(addToCartMode("loading"), "login");
  assert.equal(addToCartMode("anonymous"), "login");
  assert.equal(addToCartMode("authenticated"), "add");
});

test("chosenQuantity and quantityChanged compare the draft with the saved quantity", () => {
  assert.equal(chosenQuantity(2, undefined), 2);
  assert.equal(chosenQuantity(2, 5), 5);
  assert.equal(quantityChanged(2, undefined), false);
  assert.equal(quantityChanged(2, 2), false);
  assert.equal(quantityChanged(2, 3), true);
});

test("focusTargetAfterRemove prefers the next line, then the previous, then the heading", () => {
  const cases = [
    [["a", "b", "c"], "a", { kind: "line", id: "b" }],
    [["a", "b", "c"], "b", { kind: "line", id: "c" }],
    [["a", "b", "c"], "c", { kind: "line", id: "b" }],
    [["a"], "a", { kind: "heading" }],
    [[], "a", { kind: "heading" }],
  ];
  for (const [ids, removed, want] of cases) assert.deepEqual(focusTargetAfterRemove(ids, removed), want);
});

test("a draft the line no longer offers is ignored (#435)", () => {
  assert.equal(chosenQuantity(2, 15, [1, 2, 3]), 2);
  assert.equal(quantityChanged(2, 15, [1, 2, 3]), false);
  assert.equal(chosenQuantity(2, 3, [1, 2, 3]), 3);
  assert.equal(quantityChanged(2, 3, [1, 2, 3]), true);
  assert.equal(quantityChanged(2, undefined, [1, 2, 3]), false);
});

test("/cart announces loading and saved changes in polite status lines", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/cart/CartView.tsx", import.meta.url), "utf8");
  assert.match(src, /<p role="status" className="text-muted">\s*\{t\(locale, "cart\.loading"\)\}/);
  // The saved line is always mounted (so its text is announced) and filled only after a write succeeds.
  assert.match(src, /<p role="status" className="sr-only">\s*\{liveText && t\(locale, liveText\.key/);
  // ...and it is rendered for the empty cart too, so removing the last line is announced (#635).
  assert.match(src, /\{empty\}\s*\{statusLine\}/);
  assert.match(src, /setCartSnapshot\(next\);\s*setSavedTotal\(next\.subtotalTwd\);/);
});

test("focusAfterReload moves focus only when the reload dropped the line (#635)", () => {
  assert.equal(focusAfterReload(["a", "b"], "a", ["a", "b"]), null);
  assert.deepEqual(focusAfterReload(["a", "b"], "a", ["b"]), { kind: "line", id: "b" });
  assert.deepEqual(focusAfterReload(["a"], "a", []), { kind: "heading" });
});

test("cartStatus says saved, or empty once the last line is gone (#635)", () => {
  assert.equal(cartStatus(2, null), null);
  assert.deepEqual(cartStatus(2, 500), { key: "cart.saved", total: 500 });
  assert.deepEqual(cartStatus(0, 0), { key: "cart.nowEmpty" });
});

test("noteFor shows an add's answer only under the option it was sent for (#959)", () => {
  const note = { variantId: "a", kind: "error" };
  assert.equal(noteFor(note, "a"), note);
  assert.equal(noteFor(note, "b"), null);
  assert.equal(noteFor(null, "a"), null);
  const src = readFileSync(new URL("../components/cart/AddToCart.tsx", import.meta.url), "utf8");
  assert.match(src, /const note = noteFor\(lastNote, chosen\.id\);/);
  assert.equal(src.match(/variantId: chosen\.id,\s*kind: /g).length, 2);
});

test("problemAfterPick clears only the edited line's error (#1007)", () => {
  const p = { line: "a", p: { key: "cart.err.tooMany" } };
  assert.equal(problemAfterPick(p, "a"), null);
  assert.equal(problemAfterPick(p, "b"), p);
  assert.equal(problemAfterPick(null, "a"), null);
});

test("CartView's quantity picker clears that line's error (#1007)", () => {
  const src = readFileSync(new URL("../components/cart/CartView.tsx", import.meta.url), "utf8");
  assert.match(src, /setProblem\(\(p\) => problemAfterPick\(p, l\.id\)\)/);
});
