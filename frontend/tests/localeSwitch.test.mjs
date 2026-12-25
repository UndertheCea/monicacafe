// A language switch keeps the page mounted (#940): `children` must sit at the same place in the tree for both
// locales, so no element whose type follows the locale may wrap them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { registerMessages, whenRegistered } from "../lib/i18n/core.ts";

const read = (name) => readFileSync(join(resolve(import.meta.dirname, ".."), "components/i18n", `${name}.tsx`), "utf8");

test("the locale picks a childless sibling before children, not a wrapper", () => {
  const src = read("LocaleMessages");
  assert.match(
    src,
    /return \(\s*<>\s*\{locale === "en" \? <EnMessages \/> : <ZhTWMessages \/>\}\s*<WhenRegistered locale=\{locale\}>\{children\}<\/WhenRegistered>\s*<\/>\s*\);/,
  );
  assert.doesNotMatch(src, /<\/(EnMessages|ZhTWMessages)>/);
});

test("each locale's provider takes no children", () => {
  for (const name of ["EnMessages", "ZhTWMessages"]) {
    assert.match(read(name), new RegExp(`export function ${name}\\(\\) \\{\\s*return null;`));
  }
});

test("children wait for the locale's messages", async () => {
  assert.match(read("LocaleMessages"), /if \(!messagesFor\(locale\)\) use\(whenRegistered\(locale\)\);\s*return children;/);
  let done = false;
  const first = whenRegistered("en");
  first.then(() => (done = true));
  await null;
  assert.equal(done, false);
  registerMessages("en", {});
  await first;
  assert.equal(whenRegistered("en"), first, "use() needs the same promise on every render");
});
