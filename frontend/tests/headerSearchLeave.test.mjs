// #1019: searching from the header asks before dropping unsaved seller edits. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mayLeave } from "../lib/dashboard/session.ts";

const shop = "https://moni.example/dashboard/shop";

test("mayLeave: asks only when something is dirty and the page would change", () => {
  const cases = [
    // dirtyCount, href, current, answer, want, asked
    [0, "/coffees?q=x", shop, false, true, 0],
    [1, "/coffees?q=x", shop, false, false, 1],
    [1, "/coffees?q=x", shop, true, true, 1],
    [2, "/coffees", shop, false, false, 1],
    [1, "/coffees?q=x", "https://moni.example/coffees?q=x", false, true, 0], // same page
  ];
  for (const [dirty, href, current, answer, want, asked] of cases) {
    let calls = 0;
    const got = mayLeave(dirty, href, current, () => {
      calls++;
      return answer;
    });
    const label = JSON.stringify({ dirty, href, current, answer });
    assert.equal(got, want, label);
    assert.equal(calls, asked, label);
  }
});

test("the header search confirms before it navigates or closes", () => {
  const src = readFileSync(new URL("../components/HeaderSearch.tsx", import.meta.url), "utf8");
  assert.match(src, /if \(!confirmLeave\(href\)\) return;\s*router\.push\(href\);\s*onDone\?\.\(\);/);
});
