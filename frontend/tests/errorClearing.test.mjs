import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("an upload that saves clears the gallery / shop-image error (#643)", () => {
  for (const f of ["components/dashboard/CoffeeGallery.tsx", "components/dashboard/ShopImages.tsx"]) {
    assert.match(read(f), /onUploaded=\{async \(u\) => \{\s*await save\(.*\);\s*setError\(null\)/, f);
  }
});

test("move, delete and load more clear the dashboard's rowError (#643)", () => {
  const src = read("components/dashboard/Dashboard.tsx");
  const body = (name) => src.slice(src.indexOf(`async function ${name}(`)).split(/\n  }\n/)[0];
  assert.match(body("move"), /setRowError\(null\)/);
  assert.match(body("loadMore"), /setRowError\(null\)/);
  assert.match(src, /deletedIds\.current\.add\(c\.id\);\s*setRowError\(null\)/);
});
