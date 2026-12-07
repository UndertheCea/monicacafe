// Reorder announcements (lib/dashboard/moveStatus.ts, #710). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { coffeeMoveStatus, photoMoveStatus } from "../lib/dashboard/moveStatus.ts";
import { t } from "../lib/i18n/dict.ts";

test("coffeeMoveStatus: 1-based new position", () => {
  assert.deepEqual(coffeeMoveStatus("Yirga", 2, -1, 5), { key: "dash.movedTo", vars: { name: "Yirga", n: 2, total: 5 } });
  assert.equal(coffeeMoveStatus("Yirga", 0, 1, 5).vars.n, 2);
});

test("photoMoveStatus: 1-based new position", () => {
  assert.deepEqual(photoMoveStatus(0, 3), { key: "img.movedTo", vars: { n: 1, total: 3 } });
});

test("move announcements read in both languages", () => {
  const c = coffeeMoveStatus("Yirga", 2, -1, 5);
  assert.equal(t("en", c.key, c.vars), "“Yirga” moved to position 2 of 5");
  assert.equal(t("zh-TW", c.key, c.vars), "「Yirga」已移到第 2 個，共 5 個");
  const p = photoMoveStatus(1, 4);
  assert.equal(t("en", p.key, p.vars), "Photo moved to position 2 of 4");
  assert.equal(t("zh-TW", p.key, p.vars), "照片已移到第 2 張，共 4 張");
});
