// Pure auth helpers (lib/auth/token.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bfcacheRestoreAction,
  createAuthEpoch,
  SESSION_HINT_COOKIE,
  bearerToken,
  clearSessionHintCookie,
  clientAddress,
  hasSessionHint,
  jwtExpiryMs,
  refreshDelayMs,
  safeNext,
  validateCredentials,
  loginProblem,
  foldEmail,
} from "../lib/auth/token.ts";

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload) => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}.sig`;

test("jwtExpiryMs", () => {
  const cases = [
    { name: "valid exp", token: jwt({ sub: "u", exp: 1_800_000_000 }), want: 1_800_000_000_000 },
    { name: "missing exp", token: jwt({ sub: "u" }), want: null },
    { name: "string exp", token: jwt({ exp: "soon" }), want: null },
    { name: "not a jwt", token: "abc", want: null },
    { name: "garbage payload", token: "a.!!!.c", want: null },
    { name: "payload not object", token: `a.${b64url(42)}.c`, want: null },
    // base64url chars (- and _) and missing padding must decode.
    { name: "url-safe alphabet", token: jwt({ exp: 1_700_000_001, n: "??>>" }), want: 1_700_000_001_000 },
  ];
  for (const c of cases) assert.equal(jwtExpiryMs(c.token), c.want, c.name);
});

test("refreshDelayMs", () => {
  const now = 1_000_000;
  const cases = [
    { name: "15 min token refreshes 1 min early", exp: now + 15 * 60_000, want: 14 * 60_000 },
    { name: "already expired → 5 s floor", exp: now - 1000, want: 5_000 },
    { name: "expires within a minute → floor", exp: now + 30_000, want: 5_000 },
    { name: "far future capped at 15 min", exp: now + 24 * 3600_000, want: 15 * 60_000 },
  ];
  for (const c of cases) assert.equal(refreshDelayMs(c.exp, now), c.want, c.name);
});

test("safeNext refuses the auth pages as a return target (#463)", () => {
  for (const n of ["/login", "/login?next=%2Fcart", "/register#a", "/menu?from=%2Fx", "/login/", "/register/?x=1"]) assert.equal(safeNext(n), "/", n);
  assert.equal(safeNext("/login?next=%2Fcart", "/dashboard"), "/dashboard");
});

test("safeNext", () => {
  const cases = [
    [null, "/"],
    ["", "/"],
    ["/coffees/123", "/coffees/123"],
    ["/dashboard?tab=coffees", "/dashboard?tab=coffees"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
    ["/api/auth/logout", "/"],
    // Browsers drop tabs / newlines and read "\\" as "/": these all resolve to //evil.com (#208).
    ["/\t/evil.com", "/"],
    ["/\n/evil.com", "/"],
    ["/\r/evil.com", "/"],
    [decodeURIComponent("/%09/evil.com"), "/"],
    ["/\\evil.com", "/"],
    ["/x\\..\\..\\evil.com", "/"],
    ["/\u0000/evil.com", "/"],
    // The parsed path is returned, so dot segments can't hide /api or a second slash.
    ["/x/../api/auth/logout", "/"],
    ["/x/..//evil.com", "/"],
    ["/api", "/"],
    ["/apiary", "/apiary"],
    ["/ok?x=1#y", "/ok?x=1#y"],
    ["/coffees/../shops", "/shops"],
    ["/shops/山田珈琲", "/shops/%E5%B1%B1%E7%94%B0%E7%8F%88%E7%90%B2"],
  ];
  for (const [input, want] of cases) assert.equal(safeNext(input), want, String(input));
  assert.equal(safeNext("nope", "/dashboard"), "/dashboard");
  // Whatever comes back must stay on our origin when a browser resolves it.
  for (const [input] of cases) {
    assert.equal(new URL(safeNext(input), "https://moni.example").origin, "https://moni.example", String(input));
  }
});

test("foldEmail NFKC-folds full-width input (#731)", () => {
  assert.equal(foldEmail("ｊｏｈｎ＠ｅｘａｍｐｌｅ．ｃｏｍ"), "john@example.com");
  assert.equal(foldEmail("　john@example.com "), "john@example.com");
  assert.equal(foldEmail("john@example.com"), "john@example.com");
  // Format characters copied with the address are dropped, like the API does (#878).
  assert.equal(foldEmail("john@example.com\u200b"), "john@example.com");
  assert.equal(foldEmail("\u200ejohn@example.com"), "john@example.com");
  assert.equal(validateCredentials("ｊｏｈｎ＠example.com", "password1"), null);
});

test("validateCredentials", () => {
  const cases = [
    { args: ["a@b.tw", "password1"], want: null },
    { args: ["  a@b.tw ", "password1"], want: null },
    { args: ["not-an-email", "password1"], want: "email" },
    { args: ["a@b.tw", "short"], want: "password" },
    { args: ["a@b.tw", "x".repeat(73)], want: "password" },
    // 24 CJK chars = 72 UTF-8 bytes (bcrypt's limit) is fine; 25 is not.
    { args: ["a@b.tw", "咖".repeat(24)], want: null },
    { args: ["a@b.tw", "咖".repeat(25)], want: "password" },
    // The minimum counts characters, like the API: 5 CJK chars (15 bytes) is too short, 8 is fine.
    { args: ["a@b.tw", "密碼密碼測"], want: "password" },
    { args: ["a@b.tw", "密碼密碼測試好長"], want: null },
    { args: ["a@b.tw", "😀".repeat(7)], want: "password" },
    { args: ["a@b.tw", "😀".repeat(8)], want: null },
    { args: ["a@b.tw", "😀".repeat(19)], want: "password" },
    { args: ["a@b.tw", null], want: null },
    { args: ["a@b.tw", "password1", "  "], want: "displayName" },
    { args: ["a@b.tw", "password1", "小明"], want: null },
    { args: ["a@b.tw", "password1", "名".repeat(51)], want: "displayName" },
  ];
  for (const c of cases) assert.equal(validateCredentials(...c.args), c.want, JSON.stringify(c.args));
});

test("loginProblem: no new-password rules on a login (#822)", () => {
  const cases = [
    { args: ["a@b.tw", "password1"], want: null },
    { args: ["a@b.tw", "abc"], want: null }, // short: the API decides
    { args: ["a@b.tw", "  abc123 "], want: null }, // under 8 once trimmed, from before #535
    { args: ["a@b.tw", "x".repeat(200)], want: null },
    { args: ["a@b.tw", ""], want: "auth.error.invalid" },
    { args: ["not-an-email", "password1"], want: "auth.error.email" },
    { args: ["", ""], want: "auth.error.email" },
  ];
  for (const c of cases) assert.equal(loginProblem(...c.args), c.want, JSON.stringify(c.args));
});

test("clientAddress", () => {
  const cases = [
    [null, undefined],
    ["", undefined],
    ["198.51.100.2", "198.51.100.2"],
    [" 198.51.100.2 ", "198.51.100.2"],
    ["2001:db8::1", "2001:db8::1"],
    ["::ffff:198.51.100.2", "::ffff:198.51.100.2"],
    ["::1", "::1"],
    // One address only: a list (an X-Forwarded-For copied in) is refused, not split.
    ["1.2.3.4, 198.51.100.2", undefined],
    ["999.1.1.1", undefined],
    ["1.2.3", undefined],
    ["evil<script>", undefined],
    ["unknown", undefined],
    ["deadbeef", undefined],
    [":", undefined],
  ];
  for (const [h, want] of cases) assert.equal(clientAddress(h), want, String(h));
});

test("bearerToken", () => {
  const cases = [
    { header: "Bearer abc.def.ghi", want: "abc.def.ghi" },
    { header: "bearer   tok ", want: "tok" },
    { header: "Basic dXNlcjpwYXNz", want: null },
    { header: "Bearer", want: null },
    { header: "Bearer ", want: null },
    { header: "Bearer a b", want: null },
    { header: "", want: null },
    { header: null, want: null },
  ];
  for (const c of cases) assert.equal(bearerToken(c.header), c.want, JSON.stringify(c.header));
});

test("hasSessionHint: only the exact hint cookie counts (#234)", () => {
  assert.equal(SESSION_HINT_COOKIE, "mc_s");
  const cases = [
    ["", false],
    ["mc_s=1", true],
    ["locale=en; mc_s=1", true],
    ["locale=en;mc_s=1; theme=x", true],
    ["mc_s_other=1", false],
    ["xmc_s=1", false],
    ["locale=mc_s=1", false],
  ];
  for (const [cookie, want] of cases) assert.equal(hasSessionHint(cookie), want, cookie);
});

test("the auth route sets and clears the hint with the refresh cookie (#234)", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../app/api/auth/[action]/route.ts", import.meta.url), "utf8");
  const sets = src.match(/cookies\.set\(SESSION_HINT_COOKIE/g) ?? [];
  assert.equal(sets.length, 2, "one set in ok(), one clear in clearCookie()");
  assert.match(src, /cookies\.set\(SESSION_HINT_COOKIE, "1", \{[^}]*maxAge: REFRESH_MAX_AGE_S/s);
});

test("refreshOutcome: only a 401 (or the Origin 403) ends the session (#228, #646)", async () => {
  const { refreshOutcome } = await import("../lib/auth/token.ts");
  const cases = [
    [200, "session"],
    [401, "signedOut"],
    [403, "signedOut"], // Origin refused: retrying can't pass it (#646)
    [null, "retry"], // network error
    [429, "retry"],
    [500, "retry"],
    [502, "retry"],
    [503, "retry"],
    [400, "retry"],
  ];
  for (const [status, want] of cases) assert.equal(refreshOutcome(status), want, String(status));
});

test("refreshRetryDelayMs: 2 s, 5 s, 15 s, then every minute (#228)", async () => {
  const { refreshRetryDelayMs } = await import("../lib/auth/token.ts");
  assert.deepEqual([0, 1, 2, 3, 4, 50].map(refreshRetryDelayMs), [2000, 5000, 15000, 60000, 60000, 60000]);
});

test("createAuthEpoch: a refresh started before a logout or login is stale (#344)", () => {
  const e = createAuthEpoch();
  const refreshA = e.current();
  assert.equal(e.stale(refreshA), false, "nothing happened meanwhile");
  e.bump(); // logout
  assert.equal(e.stale(refreshA), true, "logout overtook the refresh");
  const refreshB = e.current();
  e.bump(); // login
  e.bump(); // logout again
  assert.equal(e.stale(refreshB), true);
  assert.equal(e.stale(e.current()), false, "a refresh started now is current");
  // Each epoch is independent (one per module / test).
  assert.equal(createAuthEpoch().current(), 0);
});

test("every sign-out path drops in-flight refreshes before clearing the session (#344, #407)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8");
  for (const name of ["logout", "logoutEverywhere", "deleteAccount"]) {
    const start = src.indexOf(`const ${name} = useCallback(`);
    assert.ok(start >= 0, name);
    const next = src.indexOf("useCallback(", start + `const ${name} = useCallback(`.length);
    const body = src.slice(start, next < 0 ? undefined : next);
    const clear = body.lastIndexOf("apply(null)");
    assert.ok(clear > 0, `${name} clears the session`);
    const before = body.slice(0, clear);
    assert.ok(before.includes("epoch.bump()"), `${name} bumps the auth epoch before apply(null)`);
    assert.ok(before.includes("setRetryAttempt(null)"), `${name} cancels a pending refresh retry`);
  }
});

test("changePassword can't be overtaken by a refresh (#495)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8");
  const start = src.indexOf("const changePassword = useCallback(");
  assert.ok(start >= 0);
  const body = src.slice(start, src.indexOf("useCallback(", start + 36));
  const post = body.indexOf('Fetch("/api/auth/password"'); // browserTimeoutFetch (#757)
  assert.ok(post > 0);
  assert.ok(body.slice(0, post).includes("withRefreshLock("), "the password request runs under the refresh lock");
  const wait = body.indexOf("await inflight");
  const firstSend = body.indexOf("await send(");
  assert.ok(wait > 0 && wait < firstSend, "waits for this tab's refresh before sending");
  const applied = body.lastIndexOf("apply(next)");
  assert.ok(applied > 0 && body.slice(0, applied).lastIndexOf("epoch.bump()") > firstSend, "bumps the epoch before applying the new session");
});

test("nextSessionKey remounts only when a different user replaces a signed-in one (#436)", async () => {
  const { nextSessionKey } = await import("../lib/auth/token.ts");
  const start = { userId: null, key: 0 };
  const a = nextSessionKey(start, "A");
  assert.deepEqual(a, { userId: "A", key: 0 }); // first sign-in: no remount
  assert.equal(nextSessionKey(a, "A"), a); // refresh as the same user
  const out = nextSessionKey(a, null);
  assert.equal(out, a); // signing out keeps the last user
  assert.deepEqual(nextSessionKey(out, "A"), { userId: "A", key: 0 }); // back in as A (#228)
  assert.deepEqual(nextSessionKey(a, "B"), { userId: "B", key: 1 }); // another tab signed in as B
  assert.deepEqual(nextSessionKey(out, "B"), { userId: "B", key: 1 });
});

test("localExpiry: the refresh timer follows the token's lifetime, not the server's clock (#622)", async () => {
  const { localExpiry, refreshDelayMs } = await import("../lib/auth/token.ts");
  const server = 1_000_000_000_000;
  const fresh = { expiresAt: server + 15 * 60_000, expiresInMs: 15 * 60_000 };
  // A browser 20 minutes fast used to see every fresh token as expired and refresh every 5 s.
  const fast = server + 20 * 60_000;
  assert.equal(refreshDelayMs(fresh.expiresAt, fast), 5_000, "the old behaviour");
  assert.equal(refreshDelayMs(localExpiry(fresh, fast), fast), 14 * 60_000);
  // A slow browser no longer waits on a far-future absolute time either.
  const slow = server - 60 * 60_000;
  assert.equal(localExpiry(fresh, slow), slow + 15 * 60_000);
  const cases = [
    { name: "no lifetime (older BFF)", p: { expiresAt: 42 }, want: 42 },
    { name: "not a number", p: { expiresAt: 42, expiresInMs: "900000" }, want: 42 },
    { name: "NaN", p: { expiresAt: 42, expiresInMs: NaN }, want: 42 },
    { name: "already expired", p: { expiresAt: 42, expiresInMs: -5 }, want: 1000 },
    { name: "capped at 15 minutes", p: { expiresAt: 42, expiresInMs: 10 * 3600_000 }, want: 1000 + 15 * 60_000 },
    { name: "normal", p: { expiresAt: 42, expiresInMs: 840_000 }, want: 841_000 },
  ];
  for (const c of cases) assert.equal(localExpiry(c.p, 1000), c.want, c.name);
});

test("the BFF sends the lifetime and AuthProvider reads every session through localExpiry (#622)", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../app/api/auth/[action]/route.ts", import.meta.url), "utf8");
  assert.match(route, /expiresInMs: Math\.max\(expiresAt - now, 0\)/);
  const provider = await readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8");
  assert.equal((provider.match(/as SessionPayload\b/g) ?? []).length, 1, "only readSession parses a session reply");
  assert.equal((provider.match(/readSession\(res\)/g) ?? []).length, 3, "refresh, login / register, password");
});

test("a refresh without the refresh cookie clears the session hint too (#623)", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../app/api/auth/[action]/route.ts", import.meta.url), "utf8");
  const refresh = src.slice(src.indexOf('case "refresh"'), src.indexOf('case "password"'));
  assert.match(refresh, /if \(!token\) return clearCookie\(fail\(401/);
});

test("clearSessionHintCookie: expires the hint on the path it was set with (#672)", () => {
  for (const [https, want] of [
    [false, "mc_s=; Path=/; Max-Age=0; SameSite=Lax"],
    [true, "mc_s=; Path=/; Max-Age=0; SameSite=Lax; Secure"],
  ]) {
    const got = clearSessionHintCookie(https);
    assert.equal(got, want);
    // Once applied, the browser's cookie string no longer carries the hint.
    assert.equal(hasSessionHint(got.split(";")[0].replace("mc_s=", "other=")), false);
  }
});

test("bfcacheRestoreAction: a restored page re-checks or drops its session (#732)", () => {
  const cases = [
    ["normal load", false, true, "authenticated", "none"],
    ["restored, still loading", true, true, "loading", "none"],
    ["restored, signed out meanwhile (hint gone)", true, false, "authenticated", "signOut"],
    ["restored anonymous, no hint", true, false, "anonymous", "none"],
    ["restored signed in, hint kept", true, true, "authenticated", "recheck"],
    ["restored anonymous, signed in elsewhere", true, true, "anonymous", "recheck"],
  ];
  for (const [name, persisted, hint, status, want] of cases) {
    assert.equal(bfcacheRestoreAction(persisted, hint, status), want, name);
  }
});

test("afterRefresh sends only once the pending refresh has settled (#868)", async () => {
  const { afterRefresh } = await import("../lib/auth/token.ts");
  const tick = () => new Promise((r) => setImmediate(r));
  const cases = [
    { name: "refresh resolves", settle: (d) => d.resolve(null) },
    { name: "refresh rejects", settle: (d) => d.reject(new Error("offline")) },
    { name: "no refresh in flight", settle: null },
  ];
  for (const { name, settle } of cases) {
    const refresh = settle ? Promise.withResolvers() : null;
    const log = [];
    const lock = async (fn) => {
      log.push("lock");
      const v = await fn();
      log.push("unlock");
      return v;
    };
    const done = afterRefresh(refresh?.promise ?? null, lock, async () => {
      log.push("send");
      return "session";
    });
    if (settle) {
      await tick();
      assert.deepEqual(log, [], `${name}: nothing runs while the refresh is pending`);
      settle(refresh);
    }
    assert.equal(await done, "session", name);
    assert.deepEqual(log, ["lock", "send", "unlock"], `${name}: sent under the lock`);
  }
});

test("login and register can't be overtaken by a refresh (#868)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8");
  for (const name of ["login", "register"]) {
    const start = src.indexOf(`const ${name} = useCallback(`);
    assert.ok(start >= 0, name);
    const body = src.slice(start, src.indexOf("useCallback(", start + `const ${name} = useCallback(`.length));
    assert.ok(body.includes(`afterRefresh(inflight, withRefreshLock, () => postAuth("${name}"`), `${name} waits for the refresh`);
    assert.ok(body.indexOf("setRetryAttempt(null)") > body.indexOf("postAuth("), `${name} cancels a pending retry once signed in`);
  }
});

test("login and register redirect only while the form is still mounted (#961)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/auth/AuthForm.tsx", import.meta.url), "utf8");
  assert.match(src, /mounted\.current = true;\s*return \(\) => \{\s*mounted\.current = false;/);
  assert.match(src, /if \(mounted\.current\) router\.replace\(next\);/);
  assert.equal(src.match(/router\.(replace|push)\(/g).length, 1);
});

test("validateCredentials measures the NFC-composed display name (#1050)", () => {
  assert.equal(validateCredentials("a@example.com", "password1", "e\u0301".repeat(50)), null);
});
