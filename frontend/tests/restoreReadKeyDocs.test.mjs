// The server's backup key cannot read, so restoring needs its own key (#995). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const doc = readFileSync(new URL("../../docs/BACKUP.md", import.meta.url), "utf8");
const restore = doc.slice(doc.indexOf("\n## Restore"), doc.indexOf("\n## The restore drill"));
const script = readFileSync(new URL("../../scripts/restore_media.sh", import.meta.url), "utf8");
const header = script.slice(0, script.indexOf("\nset -eu"));
const override = /-e BACKUP_S3_ACCESS_KEY=… -e BACKUP_S3_SECRET_KEY=…/;

test("Restore asks for a read + list key kept off the server and uses it for steps 1 and 4", () => {
  assert.match(restore, /\*\*read \+ list\*\*/);
  assert.match(restore, /keep it off the server/);
  assert.match(restore, /^export AWS_ACCESS_KEY_ID=…\s+AWS_SECRET_ACCESS_KEY=…/m);
  assert.match(restore, /^docker compose .* run --rm .*-e BACKUP_S3_ACCESS_KEY=… .*backup sh .*--from-backup-bucket$/m);
  assert.match(restore, override);
});

test("restore_media.sh's header says so", () => {
  assert.match(header, /read \+ list key/);
  assert.match(header, override);
});
