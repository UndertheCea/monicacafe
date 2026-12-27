// Starting again after a restore must bring back the profiled services (#986). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const doc = readFileSync(new URL("../../docs/BACKUP.md", import.meta.url), "utf8");
const restore = doc.slice(doc.indexOf("\n## Restore"), doc.indexOf("\n## The restore drill"));
const startAgain = restore.slice(restore.indexOf("**5. Start again"));

test("starting again includes the backup service and mentions the worker", () => {
  assert.notEqual(restore.indexOf("**5. Start again"), -1);
  assert.match(startAgain, /^docker compose --profile prod up -d --wait$/m);
  assert.match(startAgain, /--profile worker/);
  assert.match(startAgain, /^docker compose --profile prod ps backup\b/m);
});
