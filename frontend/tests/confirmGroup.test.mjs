// ConfirmButton's blur rule (lib/confirmGroup.ts, #774). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blurLeavesGroup } from "../lib/confirmGroup.ts";

test("blurLeavesGroup: a pointer press inside the group never counts as leaving it", () => {
  const cases = [
    [true, false, false], // Tab between the buttons
    [false, false, true], // Tab out, click elsewhere
    [false, true, false], // macOS Safari / Firefox: pressing Yes blurs Cancel with relatedTarget null
    [true, true, false],
  ];
  for (const [relatedInside, pressedInside, want] of cases) {
    assert.equal(blurLeavesGroup(relatedInside, pressedInside), want, `${relatedInside},${pressedInside}`);
  }
});
