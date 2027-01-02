// /account form helpers (lib/auth/account.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  accountDeletionBlock,
  accountLoginRedirect,
  cleanDisplayName,
  confirmFocusTarget,
  displayNameChanged,
  deleteAccountErrorKey,
  passwordChangeProblem,
  passwordErrorKey,
} from "../lib/auth/account.ts";

test("passwordChangeProblem", () => {
  const cases = [
    { name: "ok", args: ["old-password", "new-password-1", "new-password-1"], want: null },
    { name: "no current", args: ["", "new-password-1", "new-password-1"], want: "current" },
    { name: "too short", args: ["old-password", "short", "short"], want: "password" },
    { name: "8 CJK chars is long enough", args: ["old-password", "咖啡咖啡咖啡咖啡", "咖啡咖啡咖啡咖啡"], want: null },
    { name: "over 72 bytes", args: ["old-password", "咖".repeat(25), "咖".repeat(25)], want: "password" },
    { name: "unchanged", args: ["same-password", "same-password", "same-password"], want: "same" },
    { name: "confirm differs", args: ["old-password", "new-password-1", "new-password-2"], want: "mismatch" },
  ];
  for (const c of cases) assert.equal(passwordChangeProblem(...c.args), c.want, c.name);
});

test("cleanDisplayName", () => {
  const cases = [
    ["  小明  ", "小明"],
    ["", null],
    ["   ", null],
    ["a".repeat(50), "a".repeat(50)],
    ["a".repeat(51), null],
    ["☕".repeat(50), "☕".repeat(50)],
  ];
  for (const [in_, want] of cases) assert.equal(cleanDisplayName(in_), want, in_);
});

test("passwordErrorKey", () => {
  const cases = [
    [["BAD_USER_INPUT", "currentPassword"], "account.error.current"],
    [["BAD_USER_INPUT", "newPassword"], "auth.error.password"],
    [["UNAVAILABLE"], "auth.error.unavailable"],
    [["INTERNAL_SERVER_ERROR"], "account.error.generic"],
  ];
  for (const [args, want] of cases) assert.equal(passwordErrorKey(...args), want, args.join(" "));
});

test("accountDeletionBlock: shop owners and admins can't delete here", () => {
  const cases = [
    [{ role: "BUYER", shop: null }, null],
    [{ role: "SELLER", shop: { id: "s" } }, "shop"],
    // a buyer token issued before opening a shop still has the shop on the session user
    [{ role: "BUYER", shop: { id: "s" } }, "shop"],
    [{ role: "ADMIN", shop: null }, "admin"],
    [{ role: "SELLER", shop: null }, null],
  ];
  for (const [user, want] of cases) assert.equal(accountDeletionBlock(user), want, JSON.stringify(user));
});

test("deleteAccountErrorKey maps backend errors to messages", () => {
  const cases = [
    [["BAD_USER_INPUT", "password"], "account.error.deletePassword"],
    [["BAD_USER_INPUT", "other"], "account.error.deleteFailed"],
    [["FORBIDDEN", "shop"], "account.delete.blockedShop"],
    [["FORBIDDEN", "role"], "account.delete.blockedAdmin"], // granted admin while /account was open (#1100)
    [["FORBIDDEN"], "account.delete.blockedShop"], // an older backend without the field
    [["FORBIDDEN", "origin"], "account.error.deleteFailed"], // the BFF refused the Origin (#646)
    [["UNAVAILABLE"], "auth.error.unavailable"],
    [["INTERNAL"], "account.error.deleteFailed"],
  ];
  for (const [[code, field], want] of cases) assert.equal(deleteAccountErrorKey(code, field), want);
});

test("exportFileName uses the Taipei date (#270)", async () => {
  const { exportFileName } = await import("../lib/auth/account.ts");
  assert.equal(exportFileName(new Date("2026-11-14T03:00:00Z")), "monicafe-data-2026-11-14.json");
  // 16:30 UTC is 00:30 the next day in Taipei.
  assert.equal(exportFileName(new Date("2026-11-14T16:30:00Z")), "monicafe-data-2026-11-15.json");
  assert.equal(exportFileName(new Date("2026-12-31T15:59:59Z")), "monicafe-data-2026-12-31.json");
});

test("formatExport pretty-prints and refuses non-JSON", async () => {
  const { formatExport } = await import("../lib/auth/account.ts");
  assert.equal(formatExport('{"a":[1],"b":null}'), '{\n  "a": [\n    1\n  ],\n  "b": null\n}\n');
  assert.throws(() => formatExport("<html>"));
});

test("displayNameChanged: an unchanged name needs no request (#340)", () => {
  const cases = [
    { clean: "Moni", current: "Moni", want: false },
    { clean: "Moni", current: "moni", want: true },
    { clean: "新名字", current: "舊名字", want: true },
    { clean: "Moni", current: undefined, want: true },
  ];
  for (const c of cases) assert.equal(displayNameChanged(c.clean, c.current), c.want, JSON.stringify(c));
});

test("confirmFocusTarget (#389)", () => {
  const idle = { confirming: false, busy: false };
  const open = { confirming: true, busy: false };
  const working = { confirming: true, busy: true };
  const cases = [
    { name: "opening focuses Yes", prev: idle, next: open, ret: false, want: "yes" },
    { name: "failed sign-out re-enables Yes", prev: working, next: open, ret: false, want: "yes" },
    { name: "starting the action moves nothing", prev: open, next: working, ret: false, want: null },
    { name: "cancel returns to the trigger", prev: open, next: idle, ret: true, want: "trigger" },
    { name: "failed delete returns to the trigger", prev: working, next: idle, ret: true, want: "trigger" },
    { name: "typing the password closes without moving focus", prev: open, next: idle, ret: false, want: null },
    { name: "no change", prev: idle, next: idle, ret: true, want: null },
  ];
  for (const c of cases) assert.equal(confirmFocusTarget(c.prev, c.next, c.ret), c.want, c.name);
});

test("accountLoginRedirect: a failed leave on an ended session still goes to log in (#494)", () => {
  const cases = [
    ["anonymous", false, "/login?next=%2Faccount"],
    ["anonymous", true, null], // sign out everywhere / delete running: it redirects home itself
    ["loading", false, null],
    ["authenticated", false, null],
    ["authenticated", true, null],
  ];
  for (const [status, leaving, want] of cases) {
    assert.equal(accountLoginRedirect(status, leaving), want, `${status} leaving=${leaving}`);
  }
});

test("accountLoginRedirect: a sign-out the user chose goes home, not to log in (#647)", () => {
  const cases = [
    ["anonymous", false, true, "/"],
    ["anonymous", true, true, null], // sign out everywhere / delete running owns the redirect
    ["anonymous", false, false, "/login?next=%2Faccount"],
    ["authenticated", false, true, null],
    ["loading", false, true, null],
  ];
  for (const [status, leaving, signedOut, want] of cases) {
    assert.equal(accountLoginRedirect(status, leaving, signedOut), want, `${status} leaving=${leaving} signedOut=${signedOut}`);
  }
});

test("sign out everywhere: the wait when rate limited, else unavailable / try again (#705)", async () => {
  const { sessionsErrorMessage } = await import("../lib/auth/account.ts");
  assert.deepEqual(sessionsErrorMessage("RATE_LIMITED", 30), { key: "error.rateLimitedSec.other", vars: { n: 30 } });
  assert.deepEqual(sessionsErrorMessage("RATE_LIMITED", 120), { key: "error.rateLimitedMin.other", vars: { n: 2 } });
  assert.deepEqual(sessionsErrorMessage("RATE_LIMITED"), { key: "error.rateLimitedMin.one", vars: { n: 1 } });
  assert.deepEqual(sessionsErrorMessage("UNAVAILABLE"), { key: "auth.error.unavailable" });
  for (const code of ["INTERNAL_SERVER_ERROR", "FORBIDDEN", ""]) {
    assert.deepEqual(sessionsErrorMessage(code), { key: "account.error.sessions" }, code);
  }
});

test("the display-name box follows the stored name only while untouched (#1025)", async () => {
  const { followName } = await import("../lib/auth/account.ts");
  const cases = [
    ["Mei", "Mei", "Mei Lin", "Mei Lin"],
    ["Mei L", "Mei", "Mei Lin", "Mei L"],
    ["", "Mei", "Mei Lin", ""],
    ["", "", "Mei", "Mei"],
    ["Mei Lin", "Mei", "Mei Lin", "Mei Lin"],
  ];
  for (const [typed, prev, next, want] of cases) {
    assert.equal(followName(typed, prev, next), want, `${typed} ${prev} -> ${next}`);
  }
});

test("delete account: a wrong password marks and focuses the password box (#1036)", () => {
  const src = readFileSync(new URL("../components/account/AccountSettings.tsx", import.meta.url), "utf8");
  const del = src.slice(src.indexOf("function DeleteAccount("));
  assert.match(del, /useFormErrors<"password">\("delete", DELETE_ORDER\)/);
  assert.match(del, /const wrongPassword = key === "account\.error\.deletePassword";\s*if \(wrongPassword\) fe\.failField\("password", \{ key \}\);/);
  assert.match(del, /closeConfirm\(!wrongPassword\)/);
  assert.match(del, /error=\{fieldMessage\(locale, fe\.errors, "password"\)\}[\s\S]*?<Input\s*\{\.\.\.p\}/);
});

test("cleanDisplayName measures the NFC-composed name (#1050)", () => {
  const name = "e\u0301".repeat(50);
  assert.equal(cleanDisplayName(name), name);
});
