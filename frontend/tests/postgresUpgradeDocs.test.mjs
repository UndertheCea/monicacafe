// The Postgres major upgrade steps: the 18+ mount path (#998) and the rebuilt backup image (#999). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const doc = readFileSync(new URL("../../docs/DEPLOY.md", import.meta.url), "utf8");
const start = doc.indexOf("\n## Upgrading Postgres to a new major");
const section = doc.slice(start, doc.indexOf("\n## ", start + 1) >>> 0).replace(/\s+/g, " ");

test("from 18 the new volume is mounted at /var/lib/postgresql", () => {
  assert.match(section, /18 and later, mount the new volume at `\/var\/lib\/postgresql` /);
  assert.match(section, /`postgres_data_18:\/var\/lib\/postgresql`/);
});

test("starting the rest rebuilds the backup image, then one backup is checked by hand", () => {
  assert.match(section, /`docker compose --profile prod up -d --build`/);
  assert.match(section, /`--profile worker`/);
  assert.match(section, /`docker compose --profile prod run --rm backup pg_dump --version` must show the new major/);
  assert.match(section, /`docker compose --profile prod run --rm backup sh \/monicacafe\/scripts\/backup\.sh`/);
});
