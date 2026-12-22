// The /shops form's React key (lib/shopQuery.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { shopFormKey } from "../lib/shopQuery.ts";

test("shopFormKey changes with every URL value the form shows (#862)", () => {
  const base = shopFormKey({ q: "moni", city: "台北", sort: "name" });
  assert.equal(shopFormKey({ sort: "name", city: "台北", q: "moni" }), base);
  assert.notEqual(shopFormKey({ q: "moni", city: "台北", sort: "" }), base);
  assert.notEqual(shopFormKey({ city: "台北", sort: "name" }), base);
  assert.notEqual(shopFormKey({ q: "moni", sort: "name" }), base);
  assert.notEqual(shopFormKey({ q: "a", sort: "" }), shopFormKey({ city: "a", sort: "" }));
  assert.equal(shopFormKey({ q: undefined, sort: "" }), shopFormKey({ sort: "" }));
});
