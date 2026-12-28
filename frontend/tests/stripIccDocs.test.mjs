// The one-off metadata strip must not delete the ICC colour profile (#997). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const doc = readFileSync(new URL("../../docs/DEPLOY.md", import.meta.url), "utf8");
const start = doc.indexOf("\n## Stripping metadata from existing images");
const section = doc.slice(start, doc.indexOf("\n## ", start + 1) >>> 0);

test("the strip command keeps the ICC colour profile", () => {
  const commands = section.replace(/\\\n\s*/g, "").split("\n").filter((l) => /^exiftool .* -all= /.test(l));
  assert.equal(commands.length, 1);
  assert.match(commands[0], / -all= --icc_profile:all -tagsfromfile @ -Orientation /);
  assert.match(section, /^# .*--icc_profile:all keeps the ICC colour profile/m);
});
