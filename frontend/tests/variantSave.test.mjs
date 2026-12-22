// Option-row save helpers (lib/dashboard/variantSave.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addedRowReset, rowPrice, variantRowDirty, variantSaveErrorKey, variantUpdateInput } from "../lib/dashboard/variantSave.ts";

test("variantUpdateInput sends stock only when changed, always with the stock last seen", () => {
  const cases = [
    ["price only", { stock: 5 }, { priceTwd: 480, stock: 5 }, undefined, { priceTwd: 480 }],
    ["stock changed", { stock: 5 }, { priceTwd: 450, stock: 12 }, undefined, { priceTwd: 450, stock: 12, expectedStock: 5 }],
    ["stock to zero", { stock: 3 }, { priceTwd: 450, stock: 0 }, undefined, { priceTwd: 450, stock: 0, expectedStock: 3 }],
    ["toggle only", { stock: 0 }, { priceTwd: 450, stock: 0 }, false, { priceTwd: 450, isAvailable: false }],
    ["everything", { stock: 1 }, { priceTwd: 1, stock: 2 }, true, { priceTwd: 1, stock: 2, expectedStock: 1, isAvailable: true }],
  ];
  for (const [name, loaded, next, avail, want] of cases) {
    assert.deepEqual(variantUpdateInput(loaded, next, avail), want, name);
  }
});

test("variantUpdateInput leaves an unchanged price out, so a stored NT$0 option can be switched off (#481)", () => {
  const legacy = { priceTwd: 0, stock: 3 };
  assert.deepEqual(variantUpdateInput(legacy, { priceTwd: 0, stock: 3 }, false), { isAvailable: false });
  assert.deepEqual(variantUpdateInput(legacy, { priceTwd: 0, stock: 8 }), { stock: 8, expectedStock: 3 });
  assert.deepEqual(variantUpdateInput(legacy, { priceTwd: 450, stock: 3 }), { priceTwd: 450 });
  assert.equal(variantUpdateInput({ priceTwd: 450, stock: 3 }, { priceTwd: 450, stock: 3 }), null);
});

test("rowPrice keeps the stored price while the box still holds it (#481)", () => {
  assert.equal(rowPrice(0, null, "0"), 0);
  assert.equal(rowPrice(0, null, " 0 "), 0);
  assert.equal(rowPrice(1200, null, "1,200"), 1200);
  assert.equal(rowPrice(0, 450, "450"), 450);
  assert.equal(rowPrice(0, null, ""), null);
  assert.equal(rowPrice(0, null, "abc"), null);
});

test("variantSaveErrorKey maps API codes to messages", () => {
  assert.equal(variantSaveErrorKey("STOCK_CHANGED"), "cf.error.stockChanged");
  assert.equal(variantSaveErrorKey("CONFLICT"), "cf.error.duplicate");
  assert.equal(variantSaveErrorKey("INTERNAL_SERVER_ERROR"), "cf.error.generic");
  assert.equal(variantSaveErrorKey("UNAVAILABLE"), "cf.error.generic");
});

test("variantRowDirty compares the checkbox with the stored switch, not with isAvailable (#318)", () => {
  // Sold out and switched off, just saved: the API says isAvailable false and
  // onSale false; the row shows "off", so nothing is left to save.
  const soldOutOff = { priceTwd: 450, stock: 0, isAvailable: false, onSale: false };
  assert.equal(variantRowDirty(soldOutOff, { priceTwd: 450, stock: 0, onSale: false }), false);
  // Sold out but switched on: unchanged row isn't dirty either.
  const soldOutOn = { priceTwd: 450, stock: 0, isAvailable: false, onSale: true };
  assert.equal(variantRowDirty(soldOutOn, { priceTwd: 450, stock: 0, onSale: true }), false);
  assert.equal(variantRowDirty(soldOutOn, { priceTwd: 450, stock: 0, onSale: false }), true);
  assert.equal(variantRowDirty(soldOutOn, { priceTwd: 450, stock: 5, onSale: true }), true);
  assert.equal(variantRowDirty(soldOutOn, { priceTwd: 480, stock: 0, onSale: true }), true);
  // An unparseable field counts as a change (Save then shows the field error).
  assert.equal(variantRowDirty(soldOutOn, { priceTwd: null, stock: 0, onSale: true }), true);
});

test("variantRowDirty: an untouched NT$0 option stored before #358 is not dirty (#434)", () => {
  const legacy = { priceTwd: 0, stock: 3, onSale: true };
  // parseWhole("0", 1, …) is null; the text still equals the stored value.
  assert.equal(variantRowDirty(legacy, { priceTwd: null, stock: 3, onSale: true, priceText: "0", stockText: "3" }), false);
  assert.equal(variantRowDirty(legacy, { priceTwd: null, stock: 3, onSale: true, priceText: " 0 ", stockText: "3" }), false);
  // Edited price, cleared box or toggled switch are changes.
  assert.equal(variantRowDirty(legacy, { priceTwd: 450, stock: 3, onSale: true, priceText: "450", stockText: "3" }), true);
  assert.equal(variantRowDirty(legacy, { priceTwd: null, stock: 3, onSale: true, priceText: "", stockText: "3" }), true);
  assert.equal(variantRowDirty(legacy, { priceTwd: null, stock: 3, onSale: false, priceText: "0", stockText: "3" }), true);
});

test("variantRowDirty: a typed 1,200 for a stored 1200 is unchanged (#464)", () => {
  const stored = { priceTwd: 1200, stock: 3, onSale: true };
  assert.equal(variantRowDirty(stored, { priceTwd: 1200, stock: 3, onSale: true, priceText: "1,200", stockText: "3" }), false);
  assert.equal(variantRowDirty(stored, { priceTwd: null, stock: 3, onSale: true, priceText: "1,200", stockText: "3" }), false);
  assert.equal(variantRowDirty(stored, { priceTwd: 1300, stock: 3, onSale: true, priceText: "1,300", stockText: "3" }), true);
});

// #616: a row's boxes follow a reload's new stored value unless the seller edited them.
test("followStored follows the stored value only for untouched boxes", async () => {
  const { followStored } = await import("../lib/dashboard/variantSave.ts");
  const cases = [
    // [text, prev stored, next stored, want]
    ["5", 5, 3, "3"], // an order took 2: the untouched box shows 3
    ["５", 5, 3, "3"], // full-width digits still read as the stored value
    [" 5 ", 5, 3, "3"],
    ["8", 5, 3, "8"], // the seller typed 8: kept
    ["", 5, 3, ""], // cleared on purpose: kept
    ["5", 5, 5, "5"], // nothing changed
    ["7", 5, 5, "7"],
    ["0", 0, 450, "450"], // price box on an NT$0 legacy row
  ];
  for (const [text, prev, next, want] of cases) {
    assert.equal(followStored(text, prev, next), want, JSON.stringify([text, prev, next]));
  }
  // An untouched row after an order took stock no longer saves anything, so it
  // can't send the old stock against the new expectedStock.
  const { variantUpdateInput } = await import("../lib/dashboard/variantSave.ts");
  assert.equal(variantUpdateInput({ priceTwd: 450, stock: 3 }, { priceTwd: 450, stock: Number(followStored("5", 5, 3)) }), null);
});

test("addVariantErrorKey names the option cap", async () => {
  const { addVariantErrorKey } = await import("../lib/dashboard/variantSave.ts");
  // The 11th option is LIMIT_REACHED (#801), not a BAD_USER_INPUT that a bad price also sends.
  assert.equal(addVariantErrorKey("LIMIT_REACHED"), "cf.error.tooManyVariants");
  assert.equal(addVariantErrorKey("BAD_USER_INPUT"), "cf.error.generic");
  // The coffee itself is gone or no longer the seller's (#801).
  assert.equal(addVariantErrorKey("NOT_FOUND"), "cf.notYours");
  assert.equal(addVariantErrorKey("FORBIDDEN"), "cf.notYours");
  assert.equal(addVariantErrorKey("STOCK_CHANGED"), "cf.error.stockChanged");
});

test("option saves refused because the option or coffee went away reload, not 'try again' (#801)", async () => {
  const { variantErrorReloads } = await import("../lib/dashboard/variantSave.ts");
  assert.equal(variantSaveErrorKey("NOT_FOUND"), "cf.error.variantGone");
  assert.equal(variantSaveErrorKey("FORBIDDEN"), "cf.notYours");
  for (const code of ["STOCK_CHANGED", "NOT_FOUND", "FORBIDDEN"]) assert.equal(variantErrorReloads(code), true, code);
  for (const code of ["CONFLICT", "BAD_USER_INPUT", "RATE_LIMITED", "INTERNAL_SERVER_ERROR"]) assert.equal(variantErrorReloads(code), false, code);
});

test("variantFieldError puts an out-of-range value under its box (#801)", async () => {
  const { variantFieldError } = await import("../lib/dashboard/variantSave.ts");
  assert.deepEqual(variantFieldError("BAD_USER_INPUT", "priceTwd"), { box: "price", key: "cf.error.price" });
  assert.deepEqual(variantFieldError("BAD_USER_INPUT", "stock"), { box: "stock", key: "cf.error.stock" });
  assert.deepEqual(variantFieldError("BAD_USER_INPUT", "weightG"), { box: "weight", key: "cf.error.weight" });
  assert.equal(variantFieldError("BAD_USER_INPUT", "expectedStock"), null);
  assert.equal(variantFieldError("BAD_USER_INPUT", "variants"), null);
  assert.equal(variantFieldError("BAD_USER_INPUT", "toString"), null);
  assert.equal(variantFieldError("BAD_USER_INPUT", undefined), null);
  assert.equal(variantFieldError("CONFLICT", "priceTwd"), null);
});

test("addedRowReset empties the sent boxes and keeps what was typed meanwhile (#870)", () => {
  const sent = { grind: "WHOLE_BEAN", weightG: "200", priceTwd: "450", stock: "5" };
  assert.deepEqual(addedRowReset(sent, sent), { grind: "WHOLE_BEAN", weightG: "", priceTwd: "", stock: "0" });
  const typed = { grind: "FINE", weightG: "450", priceTwd: "450", stock: "5" };
  assert.deepEqual(addedRowReset(typed, sent), { grind: "FINE", weightG: "450", priceTwd: "", stock: "0" });
});
