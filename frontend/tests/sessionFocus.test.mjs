// #919: the inline sign-in takes focus from the locked form, then hands it back. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { signInFocusField, signInReturnTarget } from "../lib/dashboard/sessionFocus.ts";

test("signInFocusField", () => {
  assert.equal(signInFocusField("a@b.tw"), "password");
  assert.equal(signInFocusField(""), "email");
});

test("signInReturnTarget: the control focused before, else a usable submit button", () => {
  const control = (name, { connected = true, disabled = false } = {}) => ({
    name,
    isConnected: connected,
    matches: (s) => s === ":disabled" && disabled,
  });
  const before = control("before");
  const gone = control("gone", { connected: false });
  const off = control("off", { disabled: true });
  const save = control("save");
  const cases = [
    [before, [save], "before"],
    [null, [save], "save"],
    [gone, [save], "save"],
    [off, [off, save], "save"],
    [null, [], null],
    [gone, [off], null],
  ];
  for (const [b, submits, want] of cases) assert.equal(signInReturnTarget(b, submits)?.name ?? null, want);
});
