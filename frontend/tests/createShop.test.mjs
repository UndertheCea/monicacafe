// createShop conflict mapping (lib/dashboard/createShop.ts, #392). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearedByNameChange, createShopConflict, createShopDirty } from "../lib/dashboard/createShop.ts";

test("createShopConflict", () => {
  const cases = [
    { name: "already owns a shop", code: "CONFLICT", field: "owner", want: "hasShop" },
    { name: "URL name taken", code: "CONFLICT", field: "slug", want: "slugTaken" },
    { name: "unknown conflict is not blamed on the URL", code: "CONFLICT", field: undefined, want: null },
    { name: "not a conflict", code: "BAD_USER_INPUT", field: "slug", want: null },
  ];
  for (const c of cases) assert.equal(createShopConflict(c.code, c.field), c.want, c.name);
});

test("createShopDirty (#987)", () => {
  const empty = { name: "", city: "", slug: "", description: "" };
  const cases = [
    { name: "nothing typed", f: empty, want: false },
    { name: "only white space", f: { name: "  ", city: "\n", slug: " ", description: "\t" }, want: false },
    { name: "a name", f: { ...empty, name: "山小孩", slug: "shan" }, want: true },
    { name: "only a city", f: { ...empty, city: "台北" }, want: true },
    { name: "only a hand-typed URL name", f: { ...empty, slug: "my-shop" }, want: true },
    { name: "only a description", f: { ...empty, description: "We roast light." }, want: true },
  ];
  for (const c of cases) assert.equal(createShopDirty(c.f), c.want, c.name);
});

test("clearedByNameChange (#1000)", () => {
  assert.deepEqual(clearedByNameChange(false), ["name", "slug"], "URL name follows the name");
  assert.deepEqual(clearedByNameChange(true), ["name"], "hand-typed URL name keeps its error");
});

test("CreateShopForm clears the description's error on edit (#1000)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/dashboard/CreateShopForm.tsx", import.meta.url), "utf8");
  assert.match(src, /setDescriptionText\(e\.target\.value\);\s*fe\.clearField\("description"\)/);
  assert.match(src, /clearedByNameChange\(slugTouched\)/);
});
