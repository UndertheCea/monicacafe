// parsePage / pageHref (#789).
import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePage, pageHref } from "../lib/coffeeFilters.ts";

test("parsePage: invalid or missing values fall back to 1", () => {
  for (const [v, want] of [
    ["abc", 1],
    ["0", 1],
    ["-3", 1],
    ["2.9", 2],
    ["3abc", 3],
    ["", 1],
    ["  ", 1],
    ["5", 5],
    ["99999999", 10000],
    [undefined, 1],
    [["4", "7"], 4],
    [[], 1],
  ]) assert.equal(parsePage({ page: v }), want, JSON.stringify(v));
  assert.equal(parsePage({}), 1);
});

test("pageHref: page 1 drops page, page n sets it", () => {
  assert.equal(pageHref({}, 1), "/coffees");
  assert.equal(pageHref({}, 3), "/coffees?page=3");
  assert.equal(pageHref({ page: "4" }, 1), "/coffees");
  assert.equal(pageHref({}, 0), "/coffees");
});

test("pageHref: keeps other params, skips blanks, takes the first array value", () => {
  assert.equal(pageHref({ q: "kenya", sort: "price" }, 2), "/coffees?q=kenya&sort=price&page=2");
  assert.equal(pageHref({ q: "", min: "  ", max: undefined, sort: "price" }, 2), "/coffees?sort=price&page=2");
  assert.equal(pageHref({ q: ["a", "b"] }, 1), "/coffees?q=a");
  assert.equal(pageHref({ q: [] }, 1), "/coffees");
});

test("pageHref: custom base and an existing page param is replaced", () => {
  assert.equal(pageHref({ q: "x" }, 2, "/shops"), "/shops?q=x&page=2");
  assert.equal(pageHref({}, 1, "/shops"), "/shops");
  assert.equal(pageHref({ page: "2", q: "x" }, 5), "/coffees?q=x&page=5");
  assert.equal(pageHref({ q: "x", page: "2" }, 3), "/coffees?q=x&page=3");
});
