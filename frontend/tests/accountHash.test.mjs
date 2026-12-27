// /account fragment links (lib/accountHash.ts, #975). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountHashTarget } from "../lib/accountHash.ts";

const ids = ["saved-coffees", "followed-shops"];

test("accountHashTarget: only a known section id", () => {
  const cases = [
    ["#saved-coffees", "saved-coffees"],
    ["#followed-shops", "followed-shops"],
    ["#saved%2Dcoffees", "saved-coffees"],
    ["", null],
    ["#", null],
    ["#unknown", null],
    ["#%", null],
  ];
  for (const [hash, want] of cases) assert.equal(accountHashTarget(hash, ids), want, hash);
});
