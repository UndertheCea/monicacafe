import { test } from "node:test";
import assert from "node:assert/strict";
import { GraphQLClient } from "../lib/gqlClient.ts";
import { TtlCache, catalogueCacheKey } from "../lib/catalogueCache.ts";

test("catalogueCacheKey: same query + variables in any key order share a key", () => {
  const a = catalogueCacheKey("{ x }", { limit: 10, offset: 20, f: { b: 1, a: [2, { d: 3, c: 4 }] } });
  const b = catalogueCacheKey("{ x }", { f: { a: [2, { c: 4, d: 3 }], b: 1 }, offset: 20, limit: 10 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(catalogueCacheKey("{ x }", { limit: 10 }), catalogueCacheKey("{ x }", { limit: 11 }));
  assert.notDeepEqual(catalogueCacheKey("{ x }"), catalogueCacheKey("{ y }"));
  assert.deepEqual(catalogueCacheKey("{ x }"), catalogueCacheKey("{ x }", {}));
  assert.deepEqual(catalogueCacheKey("{ x }", { a: undefined }), catalogueCacheKey("{ x }", {}));
});

// cachedServerQuery relies on this: a GraphQL error sent as HTTP 200 makes
// the request throw, and a thrown call is never stored by TtlCache.
test("a 200 response with GraphQL errors throws, so it is never cached (#361)", async () => {
  const bodies = [
    { errors: [{ message: "db down", extensions: { code: "INTERNAL" } }], data: null },
    { data: { x: 1 } },
  ];
  let calls = 0;
  const client = new GraphQLClient("http://api.test/graphql", {
    fetch: async () =>
      new Response(JSON.stringify(bodies[calls++]), { status: 200, headers: { "content-type": "application/json" } }),
  });
  await assert.rejects(client.request("{ x }"));
  assert.deepEqual(await client.request("{ x }"), { x: 1 });
  assert.equal(calls, 2);
});

function clock() {
  let t = 0;
  return { now: () => t, advance: (ms) => (t += ms) };
}

test("TtlCache serves a fresh entry, and refetches a stale one before serving it (#930)", async () => {
  const c = clock();
  const cache = new TtlCache(60_000, 600_000, 10, c.now);
  let n = 0;
  const load = async () => ++n;
  assert.equal(await cache.get("k", load), 1);
  c.advance(59_999);
  assert.equal(await cache.get("k", load), 1);
  c.advance(1);
  assert.equal(await cache.get("k", load), 2, "a 60 s old answer is not served; the new one is");
  c.advance(8 * 3600_000);
  assert.equal(await cache.get("k", load), 3, "after a quiet night the first visitor gets a fresh answer");
});

test("TtlCache: a failed refetch serves the old answer for a bounded time, and never stores the error", async () => {
  const c = clock();
  const cache = new TtlCache(60_000, 600_000, 10, c.now);
  assert.equal(await cache.get("k", async () => "old"), "old");
  const fail = async () => {
    throw new Error("api down");
  };
  c.advance(60_000);
  assert.equal(await cache.get("k", fail), "old");
  c.advance(600_000);
  await assert.rejects(cache.get("k", fail), /api down/);
  await assert.rejects(new TtlCache(1, 1, 10, c.now).get("x", fail), /api down/, "no old answer: the error is thrown");
  assert.equal(await cache.get("k", async () => "new"), "new");
});

test("TtlCache: concurrent misses share one load; keys are separate; the oldest entry is evicted", async () => {
  const c = clock();
  const cache = new TtlCache(60_000, 0, 2, c.now);
  let n = 0;
  let release;
  const gate = new Promise((r) => (release = r));
  const slow = async () => {
    n++;
    await gate;
    return "v";
  };
  const both = Promise.all([cache.get("a", slow), cache.get("a", slow)]);
  release();
  assert.deepEqual(await both, ["v", "v"]);
  assert.equal(n, 1);
  assert.equal(await cache.get("b", async () => "b"), "b");
  assert.equal(await cache.get("c", async () => "c"), "c");
  assert.equal(await cache.get("a", async () => "a2"), "a2", "a was evicted as the oldest of three");
  assert.equal(await cache.get("c", async () => "c2"), "c");
});
