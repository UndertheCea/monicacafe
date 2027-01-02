import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("option rows: removal and fresh keys (#642)", async () => {
  const { removeAt, freshKeys, focusIndexAfterRemoval } = await import("../lib/dashboard/optionRows.ts");
  assert.deepEqual(removeAt([10, 11, 12], 1), [10, 12]);
  assert.deepEqual(freshKeys(5, 3), [5, 6, 7]);
  assert.deepEqual(freshKeys(5, 0), []);
  for (const [before, removed, want] of [
    [3, 0, 0], // the next row took its place
    [3, 1, 1],
    [3, 2, 1], // last row removed: the one before
    [2, 1, 0],
    [1, 0, null], // nothing left: the Add option button
  ]) {
    assert.equal(focusIndexAfterRemoval(before, removed), want, `${before} rows, removed ${removed}`);
  }
});

test("NewCoffeeForm keys option rows by id and manages focus (#642)", () => {
  const src = readFileSync(new URL("../components/dashboard/NewCoffeeForm.tsx", import.meta.url), "utf8");
  assert.ok(!/<li key=\{i\}/.test(src));
  assert.match(src, /key=\{rowKeys\[i\]\}/);
  assert.match(src, /focusIndexAfterRemoval/);
});

test("NewCoffeeForm groups each option row under a numbered legend (#1092)", () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(
    read("components/dashboard/NewCoffeeForm.tsx"),
    /<fieldset className="m-0 min-w-0 border-0 p-0">\s*<legend className="sr-only">\{t\(locale, "cf\.optionN", \{ n: i \+ 1 \}\)\}<\/legend>/,
  );
  for (const locale of ["en", "zh-TW"]) {
    assert.match(read(`lib/i18n/messages.${locale}.ts`), /"cf\.optionN": "[^"]*\{n\}[^"]*"/, locale);
  }
});
