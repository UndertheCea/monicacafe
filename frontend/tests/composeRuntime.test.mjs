// Redeploys keep the site up (#582) and CI keeps every master result (#583).
// Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

/** The lines of one top-level compose service (two-space indented key). */
function service(compose, name) {
  const lines = compose.split("\n");
  const start = lines.findIndex((l) => l === `  ${name}:`);
  assert.ok(start >= 0, `compose has a ${name} service`);
  const end = lines.findIndex((l, i) => i > start && /^ {2}\S/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

test("nginx restarts with the upstreams it resolved at start", () => {
  const nginx = service(read("docker-compose.yml"), "nginx");
  for (const dep of ["frontend", "backend", "seaweedfs"]) {
    const re = new RegExp(`\\n {6}${dep}:\\n {8}condition: service_healthy\\n {8}restart: true\\n`);
    assert.match(nginx, re, `nginx depends_on ${dep} without restart: true`);
  }
});

test("the API gets longer than its shutdown budget to stop", () => {
  const m = service(read("docker-compose.yml"), "backend").match(/\n {4}stop_grace_period: (\d+)s\n/);
  assert.ok(m, "backend has no stop_grace_period");
  // cmd/server: 10 s for requests + sweeps + 3 s error-report flush.
  assert.ok(Number(m[1]) >= 15, `stop_grace_period ${m[1]}s is too short`);
});

test("CI cancels superseded runs only for pull requests", () => {
  assert.match(read(".github/workflows/ci.yml"), /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
});
