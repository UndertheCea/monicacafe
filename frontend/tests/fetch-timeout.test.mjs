// Server-side fetch timeout (lib/fetch-timeout.ts, #529). Run with `npm test`.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { SERVER_FETCH_TIMEOUT_MS, withTimeout } from "../lib/fetch-timeout.ts";

// AbortSignal.timeout timers are unref'd; keep the event loop alive while a test waits on one.
const keepAlive = setInterval(() => {}, 100);
after(() => clearInterval(keepAlive));

// A fetch that never answers but rejects when its signal aborts, like the real one.
const hanging = (_input, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason));
  });

test("the default timeout is 8 s", () => {
  assert.equal(SERVER_FETCH_TIMEOUT_MS, 8000);
});

test("withTimeout aborts a request that never answers", async () => {
  await assert.rejects(withTimeout(hanging, 20)("http://x/graphql", {}), (e) => e.name === "TimeoutError");
});

test("withTimeout passes the response through and keeps the other init fields", async () => {
  let seen;
  const ok = new Response("{}");
  const f = withTimeout(async (_i, init) => {
    seen = init;
    return ok;
  }, 1000);
  assert.equal(await f("http://x", { method: "POST" }), ok);
  assert.equal(seen.method, "POST");
  assert.ok(seen.signal instanceof AbortSignal);
});

test("withTimeout still honours the caller's own signal", async () => {
  const ctl = new AbortController();
  const p = withTimeout(hanging, 5000)("http://x", { signal: ctl.signal });
  ctl.abort(new DOMException("gone", "AbortError"));
  await assert.rejects(p, (e) => e.name === "AbortError");
});

// #756 / #757: every side has a timeout; the browser's sits between the server's 8 s and nginx's 30 s.
import { BROWSER_FETCH_TIMEOUT_MS, fetchTimeoutMs } from "../lib/fetch-timeout.ts";
import { readFileSync } from "node:fs";

test("server and browser timeouts: 8 s on the server, 15 s in the browser, below nginx's 30 s", () => {
  assert.equal(fetchTimeoutMs(true), 8000);
  assert.equal(fetchTimeoutMs(false), BROWSER_FETCH_TIMEOUT_MS);
  assert.ok(BROWSER_FETCH_TIMEOUT_MS > 8000 && BROWSER_FETCH_TIMEOUT_MS < 30000);
  const nginx = readFileSync(new URL("../../nginx/nginx.conf", import.meta.url), "utf8");
  for (const m of nginx.matchAll(/proxy_read_timeout\s+(\d+)s;/g)) assert.ok(Number(m[1]) * 1000 > BROWSER_FETCH_TIMEOUT_MS);
});

test("every GraphQL client and every /api/auth call carries a timeout", () => {
  const gql = readFileSync(new URL("../lib/graphql.ts", import.meta.url), "utf8");
  const clients = [...gql.matchAll(/new GraphQLClient\(endpoint, \{([\s\S]*?)\}\);/g)].map((m) => m[1]);
  assert.equal(clients.length, 4);
  for (const c of clients) assert.match(c, /fetch: (sideTimeoutFetch|timeoutFetch)/);
  const auth = readFileSync(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /[^A-Za-z]fetch\(/, "AuthProvider uses browserTimeoutFetch, not bare fetch");
  assert.equal(auth.match(/browserTimeoutFetch\(/g).length, 6);
});
