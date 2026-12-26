// #920: after an action removes the control that was used, focus lands somewhere sensible. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { returnFocusAfterPost } from "../lib/focusReturn.ts";
import { staleRowGone } from "../lib/moderation.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const has = (source, ...patterns) => patterns.forEach((p) => assert.match(source, p));

test("focusIfLost leaves focus the visitor moved", () => {
  has(read("components/focusAfterRemoval.ts"), /export function focusIfLost[^{]*\{\s*if \(el && focusLost\(\)\) el\.focus\(\);/);
});

test("discarding a restored draft focuses the name field", () => {
  has(read("components/dashboard/NewCoffeeForm.tsx"), /function discardDraft\(\) \{[^}]*namedItem\("name"\)[^\n]*\?\.focus\(\);/);
});

test("opening a shop focuses its name", () => {
  has(
    read("components/dashboard/Dashboard.tsx"),
    /opened\.current = true;\s*void fetchShop\(\);/,
    /focusIfLost\(shopHeading\.current\);\s*\}, \[load\]\);/,
    /<SectionTitle ref=\{shopHeading\} tabIndex=\{-1\}/,
  );
});

test("retrying the option reload focuses the options heading", () => {
  has(
    read("components/dashboard/VariantManager.tsx"),
    /retriedReload\.current = true;\s*void fetchCoffee\(\);/,
    /focusIfLost\(document\.getElementById\("variants-heading"\)\);\s*\}, \[reloadFailed\]\);/,
    /<h3 id="variants-heading" tabIndex=\{-1\}/,
  );
});

test("adding the last option focuses the note that replaces the form", () => {
  has(
    read("components/dashboard/VariantManager.tsx"),
    /addedOption\.current = true;/,
    /optionCount < LIMITS\.variants\) return;[\s\S]*?focusIfLost\(capNote\.current\);\s*\}, \[optionCount\]\);/,
    /ref=\{capNote\} tabIndex=\{-1\} role="note"/,
  );
});

test("uploading the last photo focuses the gallery heading", () => {
  has(
    read("components/dashboard/CoffeeGallery.tsx"),
    /const filled = count\.current < MAX_COFFEE_IMAGES && urls\.length >= MAX_COFFEE_IMAGES;/,
    /if \(filled\) focusIfLost\(heading\.current\);\s*\}, \[urls\.length\]\);/,
    /<h3 ref=\{heading\} id=\{`gallery-\$\{coffee\.id\}`\} tabIndex=\{-1\}/,
  );
});

test("staleRowGone", () => {
  const cases = [
    ["a", [{ id: "a" }, { id: "b" }], false],
    ["a", [{ id: "b" }], true],
    ["a", [], true],
    ["a", null, true], // the reload failed: the table is gone
  ];
  for (const [id, rows, want] of cases) assert.equal(staleRowGone(id, rows), want, JSON.stringify(rows));
});

test("a stale admin action whose row vanishes keeps its message and focuses the section heading", () => {
  has(read("components/admin/ReasonPrompt.tsx"), /reloadLists\(\);[^\n]*\n\s*onStale\?\.\(message\);/);
  const admin = read("components/admin/AdminScreen.tsx");
  has(
    admin,
    /if \(noticed\) focusIfLost\(heading\.current\);/,
    /<SectionTitle ref=\{heading\} id=\{id\} tabIndex=\{-1\}>/,
    /<div role="alert"[^>]*>\s*<FormError>\{t\(locale, notice\.key, notice\.vars\)\}/,
  );
  // All four lists with row actions wire it up.
  assert.equal(admin.match(/notice=\{stale\.notice\}/g).length, 4);
  assert.equal(admin.match(/stale\.refuse\(/g).length, 4);
});

test("a finished comment save or post takes focus back only when it was lost (#960)", () => {
  const body = { isConnected: true };
  const submit = { isConnected: true };
  const cases = [
    [null, true],
    [body, true],
    [submit, true], // about to be disabled by the emptied box
    [{ isConnected: false }, true],
    [{ isConnected: true }, false], // moved to another control
  ];
  for (const [active, want] of cases) assert.equal(returnFocusAfterPost(active, body, submit), want);
  has(read("components/coffees/CommentBody.tsx"), /focusIfLost\(editRef\.current\);\s*\}, \[draft\]\);/);
  const form = read("components/coffees/CommentForm.tsx");
  has(form, /returnFocusAfterPost\(document\.activeElement, document\.body, submit\)\) \{\s*document\.getElementById/, /<Button ref=\{submitRef\} type="submit"/);
  assert.doesNotMatch(read("components/coffees/CommentBody.tsx"), /editRef\.current\?\.focus\(\)/);
});

test("an add that empties the picker takes only lost focus (#968)", () => {
  const src = read("components/cart/AddToCart.tsx");
  has(src, /if \(refocus\.current\) focusIfLost\(noneRef\.current\);/);
  assert.doesNotMatch(src, /noneRef\.current\?\.focus\(\)/);
});
