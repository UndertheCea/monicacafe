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

// GitHub keeps one pending run per concurrency group and cancels the older
// one, so pushes to master and merged-branch cleanups each get a group of
// their own (#1052).
test("CI groups pushes by commit, branch cleanup by branch", () => {
  assert.match(read(".github/workflows/ci.yml"), /group: ci-\$\{\{ github\.event_name == 'pull_request' && github\.ref \|\| github\.sha \}\}/);
  assert.match(read(".github/workflows/branch-cleanup.yml"), /group: branch-cleanup-\$\{\{ github\.event\.pull_request\.head\.ref \|\| 'manual' \}\}/);
});

// The BFF accepts only SITE_URL's origin, so a SITE_URL that doesn't follow
// HTTP_PORT makes every sign-in a 403 on another port (#823).
test("branch cleanup fails on GitHub API errors instead of passing (#1059)", () => {
  const wf = read(".github/workflows/branch-cleanup.yml");
  assert.doesNotMatch(wf, /mapfile[^\n]*< <\(/, "a process substitution hides gh api's failure from set -e");
  assert.doesNotMatch(wf, /git\/ref\/[^\n]*2>\/dev\/null\)\s*\|\|/, "only a 404 may read as a missing ref");
  assert.equal(wf.match(/grep -q 'HTTP 404'/g)?.length, 2, "both jobs tell a 404 from other errors");
});

test("compose's SITE_URL defaults follow HTTP_PORT, and .env.example leaves it empty", () => {
  const compose = read("docker-compose.yml");
  const defaults = [...compose.matchAll(/\n\s+SITE_URL: (.+)\n/g)].map((m) => m[1]);
  assert.ok(defaults.length >= 2, "compose sets SITE_URL for the API and the frontend");
  for (const d of defaults) assert.equal(d, "${SITE_URL:-http://localhost:${HTTP_PORT:-80}}");
  assert.match(read(".env.example"), /\nSITE_URL=\n/);
  // Port 80 still means the plain localhost origin the BFF compares with.
  assert.equal(new URL("http://localhost:80").origin, "http://localhost");
});
