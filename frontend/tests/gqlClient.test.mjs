// The site's own GraphQL client (lib/gqlClient.ts, #592). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GraphQLClient, GraphQLRequestError, operationName, parseResult } from "../lib/gqlClient.ts";

const json = (body, status = 200, headers = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** A client whose fetch answers `res` and records what it was sent. */
function client(res, options = {}) {
  const sent = [];
  const c = new GraphQLClient("http://api.test/graphql", {
    ...options,
    fetch: async (url, init) => {
      sent.push({ url: String(url), init });
      if (res instanceof Error) throw res;
      return res;
    },
  });
  return { c, sent };
}

test("operationName reads the document's own name", () => {
  const cases = [
    ["query Me { me { id } }", "Me"],
    ["\n  mutation AddToCart($v: ID!) { x }", "AddToCart"],
    ["subscription  Feed_2 { x }", "Feed_2"],
    ["{ me { id } }", undefined],
    ["query { me { id } }", undefined],
    ["queryMe { x }", undefined],
    ["", undefined],
  ];
  for (const [doc, want] of cases) assert.equal(operationName(doc), want, JSON.stringify(doc));
});

test("parseResult accepts GraphQL results only", () => {
  const cases = [
    ['{"data":{"x":1}}', { data: { x: 1 }, errors: undefined }],
    ['{"errors":[{"message":"m"}],"data":null}', { data: null, errors: [{ message: "m" }] }],
    ['{"errors":"nope"}', { data: undefined, errors: undefined }],
    ["<html>429 Too Many Requests</html>", undefined],
    ["", undefined],
    ["[]", undefined],
    ["null", undefined],
    ['{"message":"not graphql"}', undefined],
  ];
  for (const [body, want] of cases) assert.deepEqual(parseResult(body), want, body);
});

test("request posts query, variables and operation name as JSON with the given options", async () => {
  const { c, sent } = client(json({ data: { me: { id: "u1" } } }), {
    headers: { Authorization: "Bearer t" },
    credentials: "include",
    cache: "no-store",
  });
  const data = await c.request("query Me($a: Int) { me { id } }", { a: 1 });
  assert.deepEqual(data, { me: { id: "u1" } });
  assert.equal(sent.length, 1);
  const { url, init } = sent[0];
  assert.equal(url, "http://api.test/graphql");
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "include");
  assert.equal(init.cache, "no-store");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.match(init.headers.Accept, /application\/graphql-response\+json/);
  assert.equal(init.headers.Authorization, "Bearer t");
  assert.deepEqual(JSON.parse(init.body), {
    query: "query Me($a: Int) { me { id } }",
    variables: { a: 1 },
    operationName: "Me",
  });
});

test("request leaves credentials and cache to fetch's defaults when not set", async () => {
  const { c, sent } = client(json({ data: {} }));
  await c.request("{ x }");
  assert.ok(!("credentials" in sent[0].init));
  assert.ok(!("cache" in sent[0].init));
  assert.deepEqual(JSON.parse(sent[0].init.body), { query: "{ x }" });
});

test("failures throw GraphQLRequestError with what the response said", async () => {
  const cases = [
    {
      name: "errors in a 200 (never cached, #361)",
      res: json({ errors: [{ message: "db down", extensions: { code: "INTERNAL" } }], data: null }),
      status: 200,
      errors: [{ message: "db down", extensions: { code: "INTERNAL" } }],
    },
    {
      name: "errors in a 422",
      res: json({ errors: [{ message: "bad", extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] }, 422),
      status: 422,
      errors: [{ message: "bad", extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }],
    },
    {
      name: "nginx 429 page: no errors, Retry-After readable (#214)",
      res: new Response("<html>429</html>", { status: 429, headers: { "retry-after": "7", "content-type": "text/html" } }),
      status: 429,
      errors: undefined,
      retryAfter: "7",
    },
    {
      name: "proxy 502 page (#527)",
      res: new Response("Bad Gateway", { status: 502 }),
      status: 502,
      errors: undefined,
    },
    {
      name: "500 with an empty body",
      res: new Response("", { status: 500 }),
      status: 500,
      errors: undefined,
    },
  ];
  for (const tc of cases) {
    const { c } = client(tc.res);
    const err = await c.request("{ x }").then(
      () => assert.fail(`${tc.name}: expected a throw`),
      (e) => e,
    );
    assert.ok(err instanceof GraphQLRequestError, tc.name);
    assert.equal(err.response.status, tc.status, tc.name);
    assert.deepEqual(err.response.errors, tc.errors, tc.name);
    if (tc.retryAfter) assert.equal(err.response.headers.get("retry-after"), tc.retryAfter, tc.name);
  }
});

test("a 200 that isn't a GraphQL result throws a plain Error (read as UNAVAILABLE)", async () => {
  const { c } = client(new Response("<html>maintenance</html>", { status: 200 }));
  const err = await c.request("{ x }").catch((e) => e);
  assert.ok(err instanceof Error);
  assert.ok(!(err instanceof GraphQLRequestError));
});

test("network errors and timeouts pass through unwrapped", async () => {
  for (const thrown of [new TypeError("fetch failed"), new DOMException("timed out", "TimeoutError")]) {
    const { c } = client(thrown);
    await assert.rejects(c.request("{ x }"), (e) => e === thrown);
  }
});

test("an empty errors list is not a failure", async () => {
  const { c } = client(json({ data: { x: 1 }, errors: [] }));
  assert.deepEqual(await c.request("{ x }"), { x: 1 });
});
