// One English word per auth action: Log in / Log out / Sign up (#741). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { en as messages } from "../lib/i18n/messages.en.ts";

test("English messages say log in / log out / sign up, never sign in / sign out / Register", () => {
  const bad = Object.entries(messages).filter(
    ([, v]) => typeof v === "string" && (/\bsign[ -]?in\b|\bsign[ -]?out\b/i.test(v) || /^Register$/.test(v)),
  );
  assert.deepEqual(bad, []);
});
