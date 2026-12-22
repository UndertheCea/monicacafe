// What the docs say an empty S3_INTERNAL_ENDPOINT means (#863). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Comment markers and line breaks removed, so rewrapping a paragraph doesn't matter.
const read = (name) =>
  readFileSync(new URL(`../../${name}`, import.meta.url), "utf8")
    .replace(/^#\s?/gm, "")
    .replace(/`/g, "")
    .replace(/\s+/g, " ");

test("the docs say empty S3_INTERNAL_ENDPOINT is the bundled SeaweedFS under compose", () => {
  // The default the wording describes.
  assert.match(read("docker-compose.yml"), /S3_INTERNAL_ENDPOINT: \$\{S3_INTERNAL_ENDPOINT:-http:\/\/seaweedfs:8333\}/);
  for (const name of [".env.example", "docs/DEPLOY.md"]) {
    const doc = read(name);
    assert.match(doc, /Under compose, empty means the bundled SeaweedFS/, name);
    assert.match(doc, /With an external store, set it \(usually to the same value as S3_ENDPOINT\)/, name);
    assert.match(doc, /Outside compose, empty means S3_ENDPOINT/, name);
  }
});
