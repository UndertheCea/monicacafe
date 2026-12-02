// Content-Security-Policy builder (lib/csp.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DENIED_FEATURES, MAP_TILE_ORIGIN, buildCsp, buildPermissionsPolicy, originOf } from "../lib/csp.ts";

const directives = (csp) =>
  Object.fromEntries(
    csp.split(";").map((d) => {
      const [k, ...v] = d.trim().split(/\s+/);
      return [k, v];
    }),
  );

test("originOf", () => {
  const cases = [
    ["http://localhost/graphql", "http://localhost"],
    ["http://localhost:4000/graphql", "http://localhost:4000"],
    ["https://cdn.example.com/m/", "https://cdn.example.com"],
    ["/graphql", null],
    ["javascript:alert(1)", null],
    ["", null],
  ];
  for (const [input, want] of cases) assert.equal(originOf(input), want, input);
});

test("production policy (compose: everything same-origin)", () => {
  const d = directives(
    buildCsp({ nonce: "abc", dev: false, graphqlUrl: "http://localhost/graphql", mediaUrl: "http://localhost/media" }),
  );
  assert.deepEqual(d["script-src"], ["'self'", "'nonce-abc'", "'strict-dynamic'"]);
  assert.deepEqual(d["img-src"], ["'self'", "data:", "blob:", "http://localhost", MAP_TILE_ORIGIN]);
  assert.deepEqual(d["connect-src"], ["'self'", "http://localhost"]);
  assert.deepEqual(d["frame-ancestors"], ["'none'"]);
  assert.deepEqual(d["object-src"], ["'none'"]);
  assert.ok(!d["script-src"].includes("'unsafe-inline'"));
  assert.ok(!d["script-src"].includes("'unsafe-eval'"));
});

test("dev policy (next dev on :3000, API on :4000, CDN media)", () => {
  const d = directives(
    buildCsp({
      nonce: "n1",
      dev: true,
      graphqlUrl: "http://localhost:4000/graphql",
      mediaUrl: "https://cdn.example.com/media",
    }),
  );
  assert.ok(d["script-src"].includes("'unsafe-eval'"));
  assert.deepEqual(d["connect-src"], ["'self'", "http://localhost:4000", "https://cdn.example.com", "ws:", "wss:"]);
  assert.ok(d["img-src"].includes("https://cdn.example.com"));
});

test("relative or bad URLs add no hosts", () => {
  const d = directives(buildCsp({ nonce: "x", dev: false, graphqlUrl: "/graphql", mediaUrl: "nope" }));
  assert.deepEqual(d["connect-src"], ["'self'"]);
  assert.deepEqual(d["img-src"], ["'self'", "data:", "blob:", MAP_TILE_ORIGIN]);
});

test("buildPermissionsPolicy denies each feature with an empty allowlist", () => {
  const cases = [
    ["default", undefined, "camera=(), microphone=(), geolocation=(), payment=(), usb=()"],
    ["one", ["camera"], "camera=()"],
    ["deduped", ["usb", "usb"], "usb=()"],
    ["none", [], ""],
  ];
  for (const [name, input, want] of cases) assert.equal(buildPermissionsPolicy(input), want, name);
  for (const f of ["camera", "microphone", "geolocation"]) assert.ok(DENIED_FEATURES.includes(f), f);
});

test("buildCsp: the S3 upload origin (#625)", () => {
  const base = { nonce: "x", dev: false, graphqlUrl: "/graphql" };
  const s3 = "https://moni.s3.ap-northeast-1.amazonaws.com";
  // Images saved under S3_ENDPOINT/S3_BUCKET: uploads and images both need it.
  let d = directives(buildCsp({ ...base, mediaUrl: "", uploadUrl: s3 + "/" }));
  assert.ok(d["connect-src"].includes(s3), "uploads PUT to the S3 origin");
  assert.ok(d["img-src"].includes(s3), "images load from the S3 origin");
  // A CDN serves images: the S3 origin is only for uploads.
  d = directives(buildCsp({ ...base, mediaUrl: "https://cdn.example.com/media", uploadUrl: s3 }));
  assert.deepEqual(d["connect-src"], ["'self'", "https://cdn.example.com", s3]);
  assert.ok(!d["img-src"].includes(s3));
  // Same origin (the compose default), empty or invalid: nothing added.
  for (const uploadUrl of [undefined, "", "/media", "javascript:alert(1)"]) {
    d = directives(buildCsp({ ...base, mediaUrl: "", uploadUrl }));
    assert.deepEqual(d["connect-src"], ["'self'"], String(uploadUrl));
    assert.deepEqual(d["img-src"], ["'self'", "data:", "blob:", MAP_TILE_ORIGIN], String(uploadUrl));
  }
});

test("compose passes S3_ENDPOINT to the frontend as UPLOAD_URL (#625)", async () => {
  const { readFile } = await import("node:fs/promises");
  const compose = await readFile(new URL("../../docker-compose.yml", import.meta.url), "utf8");
  assert.match(compose, /^\s+UPLOAD_URL: \$\{S3_ENDPOINT:-\}$/m);
  const proxy = await readFile(new URL("../proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /uploadUrl: process\.env\.UPLOAD_URL/);
});
