// Admin lists after a moderation action (lib/adminReload.ts, #856). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { reloadChunks } from "../lib/adminReload.ts";

test("reloadChunks refetches as many rows as are shown, within the API's limit", () => {
  const cases = [
    [0, [[0, 20]]], // nothing shown yet (first load, new search)
    [19, [[0, 20]]], // a removed row is backfilled, as before
    [40, [[0, 40]]],
    [100, [[0, 100]]],
    [101, [[0, 100], [100, 1]]],
    [240, [[0, 100], [100, 100], [200, 40]]],
  ];
  for (const [loaded, want] of cases) {
    assert.deepEqual(reloadChunks(loaded, 20).map((c) => [c.offset, c.limit]), want, `${loaded} rows`);
  }
});

test("while an admin action is in flight, its list's other row actions are disabled (#856)", () => {
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/= useListBusy\(\);/g)?.length, 4, "reports, users, shops and taken-down coffees");
  assert.equal(src.match(/disabled=\{busy\}/g)?.length, 5, "dismiss, actioned, remove, suspend / reinstate, restore");
  assert.doesNotMatch(src, /setActing\(null\);\s*update\(/, "a finished action closes only its own prompt");
});

test("a new user / shop search closes the open suspend prompt (#954)", () => {
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  const searches = src.match(/onSearch=\{\(q\) => \{[^}]*\}/g) ?? [];
  assert.equal(searches.length, 2, "users and shops");
  for (const s of searches) assert.match(s, /setActing\(null\)/);
});
