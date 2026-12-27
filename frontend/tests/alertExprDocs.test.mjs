// The 5xx-rate alert in docs/DEPLOY.md must fire when only one kind of error has happened (#976).
// Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const doc = readFileSync(new URL("../../docs/DEPLOY.md", import.meta.url), "utf8");

test("every summed term in the 5xx alert's numerator falls back to vector(0)", () => {
  const block = [...doc.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]).find((b) => b.includes('status="server_error"'));
  assert.ok(block, "alert expression not found");
  const [numerator, denominator] = block.split(/^\s*\/ /m);
  assert.ok(denominator, "no denominator");
  const terms = numerator.split("\n").filter((line) => line.includes("sum(rate("));
  assert.equal(terms.length, 2);
  for (const term of terms) assert.match(term, /\(sum\(rate\(.*\)\) or vector\(0\)\)\s*$/, term);
});
