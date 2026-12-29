// CSP violation reports have a rate limit of their own (#1038): a burst of them
// must not use up the visitor's /api/auth/* allowance.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CSP_REPORT_PATH } from "../lib/csp.ts";

const conf = readFileSync(new URL("../../nginx/nginx.conf", import.meta.url), "utf8").replace(/(^|\s)#.*$/gm, "$1");

/** The directives of `location <name> { … }`, without its limit_req line. */
function location(name) {
  const body = conf.split(`location ${name} {`)[1]?.split("}")[0];
  assert.ok(body, `location ${name} found`);
  const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
  return {
    limit: lines.filter((l) => l.startsWith("limit_req ")),
    rest: lines.filter((l) => !l.startsWith("limit_req ")),
  };
}

test("the CSP report path has its own limit_req zone", () => {
  const report = location(`= ${CSP_REPORT_PATH}`);
  assert.equal(report.limit.length, 1);
  const zone = /zone=(\w+)/.exec(report.limit[0])[1];
  assert.notEqual(zone, "auth");
  assert.match(conf, new RegExp(`limit_req_zone \\$limit_key zone=${zone}:`));
  assert.equal([...conf.matchAll(new RegExp(`limit_req zone=${zone}\\b`, "g"))].length, 1);
});

test("otherwise it is proxied like /api/", () => {
  assert.deepEqual(location(`= ${CSP_REPORT_PATH}`).rest, location("/api/").rest);
});
