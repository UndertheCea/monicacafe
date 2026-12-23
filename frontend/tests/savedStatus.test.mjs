// "Saved" confirmation clears on edit (lib/savedStatus.ts, #556). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { savedAfterEdit, settledAfterSend, unchangedSinceSend } from "../lib/savedStatus.ts";

test("savedAfterEdit", () => {
  const cases = [
    { saved: true, before: "Ana", after: "Ana B", want: false },
    { saved: true, before: true, after: false, want: false },
    { saved: true, before: "Ana", after: "Ana", want: true },
    { saved: false, before: "Ana", after: "Ana B", want: false },
    { saved: false, before: false, after: false, want: false },
  ];
  for (const c of cases) assert.equal(savedAfterEdit(c.saved, c.before, c.after), c.want, JSON.stringify(c));
});

test("settledAfterSend: only a box still holding what was sent is replaced (#894, #895)", () => {
  const cases = [
    // [name, current, sent, next, want]
    ["unchanged comment empties", "Nice cup", "Nice cup", "", ""],
    ["typed while posting stays", "Nice cup, and", "Nice cup", "", "Nice cup, and"],
    ["started a second comment", "Another", "Nice cup", "", "Another"],
    ["unchanged edit closes", "fixed", "fixed", null, null],
    ["edit typed into stays open", "fixed!", "fixed", null, "fixed!"],
    ["unchanged name takes the cleaned copy", "  Amy ", "  Amy ", "Amy", "Amy"],
    ["name typed while saving stays", "Amy Chen", "Amy", "Amy", "Amy Chen"],
    ["whitespace counts as a change", "Amy ", "Amy", "Amy", "Amy "],
  ];
  for (const [name, current, sent, next, want] of cases) {
    assert.equal(settledAfterSend(current, sent, next), want, name);
  }
});

test("unchangedSinceSend: a form is saved only while it holds what was sent (#901)", () => {
  const sent = { price: "450", stock: "3", onSale: true };
  const cases = [
    // [name, current, want]
    ["untouched", { ...sent }, true],
    ["a box typed into", { ...sent, price: "4500" }, false],
    ["switch flipped", { ...sent, onSale: false }, false],
    ["whitespace counts as a change", { ...sent, stock: "3 " }, false],
  ];
  for (const [name, current, want] of cases) assert.equal(unchangedSinceSend(current, sent), want, name);
});
