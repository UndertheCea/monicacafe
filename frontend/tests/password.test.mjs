// Password length rule (lib/auth/password.ts), mirroring auth.ValidatePassword. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { passwordLengthOk } from "../lib/auth/password.ts";

test("passwordLengthOk matches the API's length rule", () => {
  const cases = [
    ["abcdefgh", true],
    ["abcdefg", false],
    ["咖啡咖啡咖啡咖啡", true], // 8 characters, 24 bytes
    ["a".repeat(72), true],
    ["a".repeat(73), false],
    ["咖".repeat(25), false], // 75 bytes
    // Surrounding spaces don't count towards the minimum (#535)...
    ["        ", false],
    ["abc     ", false],
    ["\tabcdefg\n", false],
    // ...but count towards the byte cap, and inner spaces count.
    [" abcdefgh ", true],
    ["abc  def", true],
    [" " + "a".repeat(72), false],
  ];
  for (const [pw, want] of cases) assert.equal(passwordLengthOk(pw), want, JSON.stringify(pw));
});

// The hint and error describe the API's rule in both locales: any characters,
// counted in bytes. zh-TW once said 英數 (letters and digits only, #613).
test("password hint and error don't limit the character set", async () => {
  const { DICTS } = await import("../lib/i18n/dict.ts");
  for (const key of ["auth.passwordHint", "auth.error.password"]) {
    assert.match(DICTS["zh-TW"][key], /8–72 個字元/, key);
    assert.doesNotMatch(DICTS["zh-TW"][key], /英數|英文|數字/, key);
    assert.match(DICTS.en[key], /8–72 characters/, key);
  }
});
