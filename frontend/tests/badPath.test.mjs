// #926: paths with a malformed percent-encoding go to the 404 page, not a bare 500. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { badPathEncoding } from "../lib/badPath.ts";

test("badPathEncoding", () => {
  for (const [p, want] of [
    ["/shops/%E0", true],
    ["/coffees/%C0%AF", true],
    ["/shops/%ff", true],
    ["/dashboard/coffees/%E0", true],
    ["/shops/%", true],
    ["/shops/moni", false],
    ["/shops/%25E0", false],
    ["/coffees/%E5%92%96%E5%95%A1", false],
    ["/shops/a%2Fb", false],
    ["/", false],
  ]) assert.equal(badPathEncoding(p), want, p);
});

test("the proxy rewrites such paths to the 404 page and still sets its headers", () => {
  const src = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
  assert.match(src, /badPathEncoding\(request\.nextUrl\.pathname\)\s*\?\s*NextResponse\.rewrite\(new URL\(BAD_PATH, request\.url\), \{ request: \{ headers \} \}\)/);
  assert.match(src, /const response = badPathEncoding/);
});
