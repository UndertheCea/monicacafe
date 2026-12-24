// #918: following a filter chip keeps focus among the chips, else on the results. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chipFocusIndex } from "../lib/chipFocus.ts";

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
