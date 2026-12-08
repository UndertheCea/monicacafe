// Coffee option rows are two columns on phones; the Grind select spans both so "Whole bean" isn't cut to
// "Whole be…" at 360 px (#721). Weight / price / stock keep sharing a row; from `sm` every field is one column.
// Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (f) => readFileSync(new URL(`../components/dashboard/${f}`, import.meta.url), "utf8");

for (const file of ["NewCoffeeForm.tsx", "VariantManager.tsx"]) {
  test(`${file}: the grind field spans the phone grid`, () => {
    const m = read(file).match(/<label className="([^"]*)">\s*\{t\(locale, "cf\.grind"\)\}/);
    assert.ok(m, "grind label not found");
    const cls = m[1].split(/\s+/);
    assert.ok(cls.includes("col-span-2"), m[1]);
    assert.ok(cls.includes("sm:col-span-1"), m[1]);
  });
}
