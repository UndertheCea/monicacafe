// CI's Go integration job runs the Postgres and SeaweedFS that compose runs:
// dependabot bumps only compose's `image:` lines, so a hard-coded tag in
// ci.yml would keep testing the old version (#1011). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

/** Every tag of `repo` named in `text` (image: lines and docker run arguments). */
export function imageTags(text, repo) {
  const esc = repo.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const re = new RegExp(`(?:^|[\\s"'])${esc}:([A-Za-z0-9._-]+)`, "gm");
  return [...new Set([...text.matchAll(re)].map((m) => m[1]))];
}

test("imageTags finds image lines and docker run arguments", () => {
  assert.deepEqual(imageTags("    image: postgres:17.12-alpine\n", "postgres"), ["17.12-alpine"]);
  assert.deepEqual(imageTags("  --entrypoint /bin/sh chrislusf/seaweedfs:4.59 /x", "chrislusf/seaweedfs"), ["4.59"]);
  // A URL scheme is not an image.
  assert.deepEqual(imageTags("DATABASE_URL: postgres://monica@localhost:5432/db", "postgres"), []);
});

for (const repo of ["postgres", "chrislusf/seaweedfs"]) {
  test(`ci.yml runs compose's ${repo} tag`, () => {
    const compose = imageTags(read("docker-compose.yml"), repo);
    const ci = imageTags(read(".github/workflows/ci.yml"), repo);
    assert.equal(compose.length, 1, `compose names one ${repo} tag: ${compose}`);
    assert.ok(ci.length > 0, `ci.yml names ${repo}`);
    assert.deepEqual(ci, compose, `ci.yml's ${repo} tags ${ci} differ from compose's ${compose}`);
  });
}
