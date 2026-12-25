// A reload that brings a newer shop must not turn untouched boxes into edits (#947). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { followShop, shopBoxes } from "../lib/dashboard/shopDraft.ts";

const prev = { name: "Moni", description: "Beans", city: "台北", lat: 25.03, lng: 121.56 };
const next = { name: "Moni Cafe", description: "Fresh beans", city: "台中", lat: 24.15, lng: 120.67 };

test("untouched boxes follow the stored shop", () => {
  assert.deepEqual(followShop(shopBoxes(prev), prev, next), shopBoxes(next));
  const padded = { ...shopBoxes(prev), name: "Moni ", lat: "25.030" };
  assert.deepEqual(followShop(padded, prev, next), shopBoxes(next));
});

test("edited boxes keep the seller's text, the others follow", () => {
  const out = followShop({ ...shopBoxes(prev), name: "My edit", description: "" }, prev, next);
  assert.deepEqual(out, { ...shopBoxes(next), name: "My edit", description: "" });
});

test("latitude and longitude move as a pair", () => {
  for (const edit of [{ lat: "23.5" }, { lng: "120" }, { lat: "" }]) {
    const boxes = { ...shopBoxes(prev), ...edit };
    const out = followShop(boxes, prev, next);
    assert.deepEqual([out.lat, out.lng], [boxes.lat, boxes.lng]);
    assert.equal(out.city, "台中");
  }
});

test("a location added or cleared elsewhere reaches blank / untouched boxes", () => {
  const none = { ...prev, lat: null, lng: null };
  assert.deepEqual(followShop(shopBoxes(none), none, next), shopBoxes(next));
  assert.deepEqual(followShop(shopBoxes(prev), prev, none), shopBoxes(none));
  assert.equal(followShop({ ...shopBoxes(none), lat: "0" }, none, next).lat, "0");
});

test("the editor follows the stored shop and merges after a save", () => {
  const src = readFileSync(new URL("../components/dashboard/ShopProfileForm.tsx", import.meta.url), "utf8");
  assert.match(src, /followShop\(/);
  assert.match(src, /mergeSavedDraft\(/);
});
