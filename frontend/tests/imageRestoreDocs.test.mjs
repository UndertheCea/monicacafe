// The image restore in docs/BACKUP.md must work on a new server (#977). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const doc = readFileSync(new URL("../../docs/BACKUP.md", import.meta.url), "utf8");
const restore = doc.slice(doc.indexOf("\n## Restore"), doc.indexOf("\n## The restore drill"));

test("the bundled store and its bucket come up before the images, and the images before the API", () => {
  const order = [
    "**4. Images**",
    "docker compose up -d --wait seaweedfs\n",
    "docker compose run --rm seaweedfs-init\n",
    "restore_media.sh /backups/media",
    "**5. Start again:**",
    "docker compose --profile prod up -d --wait\n",
  ].map((text) => {
    const at = restore.indexOf(text);
    assert.notEqual(at, -1, text);
    return at;
  });
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(restore, /skip these two with an external S3 provider/);
});
