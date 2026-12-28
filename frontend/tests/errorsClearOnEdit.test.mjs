// Errors that go away when the person acts on them (#1001, #1002). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("NewCoffeeForm: Discard draft clears the form's errors (#1001)", () => {
  const src = read("components/dashboard/NewCoffeeForm.tsx");
  const body = src.slice(src.indexOf("function discardDraft()"));
  const end = body.indexOf("\n  }\n");
  assert.ok(end > 0);
  assert.match(body.slice(0, end), /fe\.clear\(\)/);
});

test("ReportButton: editing the note clears the error (#1002)", () => {
  const src = read("components/ReportButton.tsx");
  assert.match(src, /value=\{note\} onChange=\{\(e\) => \(setNote\(e\.target\.value\), setError\(null\)\)\}/);
});
