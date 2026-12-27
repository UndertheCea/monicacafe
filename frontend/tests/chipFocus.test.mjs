// #918: following a filter chip keeps focus among the chips, else on the results. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chipFocusIndex, followStep, isPlainClick } from "../lib/chipFocus.ts";

test("chipFocusIndex: same place, else the last chip, else the heading", () => {
  const cases = [
    // clicked, chips left, want
    [0, 2, 0],
    [1, 3, 1],
    [2, 2, 1], // the last chip was removed
    [3, 1, 0], // "Clear all" leaves the search chip
    [0, 0, null],
    [3, 0, null],
  ];
  for (const [clicked, count, want] of cases) assert.equal(chipFocusIndex(clicked, count), want, `${clicked}/${count}`);
});

test("both lists with chips have a focusable results target", () => {
  for (const page of ["coffees", "shops"]) {
    const src = readFileSync(new URL(`../app/${page}/page.tsx`, import.meta.url), "utf8");
    assert.match(src, /data-results-heading/, page);
    assert.match(src, /tabIndex=\{-1\}/, page);
  }
});

test("followStep: wait while the link is there, move only when it took focus with it (#974)", () => {
  const cases = [
    // linkConnected, focusLost, focusOnLink, want
    [true, false, true, "wait"], // navigation still loading
    [true, true, false, "wait"],
    [true, false, false, "stop"], // the visitor moved on
    [false, true, false, "move"], // the link went, and focus with it
    [false, false, false, "stop"], // gone, but focus is somewhere real
  ];
  for (const [linkConnected, focusLost, focusOnLink, want] of cases)
    assert.equal(followStep({ linkConnected, focusLost, focusOnLink }), want, JSON.stringify({ linkConnected, focusLost, focusOnLink }));
});

test("isPlainClick: modified clicks open a new tab and leave focus alone", () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  assert.equal(isPlainClick(plain), true);
  for (const k of ["metaKey", "ctrlKey", "shiftKey", "altKey"]) assert.equal(isPlainClick({ ...plain, [k]: true }), false, k);
  assert.equal(isPlainClick({ ...plain, button: 1 }), false);
});

test("links that vanish once followed keep focus (#974)", () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(read("components/PastLastPage.tsx"), /<KeepFocus[^>]*>\s*<Button href=\{href\}/);
  assert.match(read("components/coffees/FilterSidebar.tsx"), /<KeepFocus[^>]*>\s*<Button href="\/coffees"/);
  assert.match(read("app/coffees/page.tsx"), /<KeepFocus[^>]*>[\s\S]*coffees\.clearFilters[\s\S]*<\/KeepFocus>/);
  assert.match(read("app/shops/page.tsx"), /<KeepFocus[^>]*>[\s\S]*shops\.clearSearch[\s\S]*<\/KeepFocus>/);
});
