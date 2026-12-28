// The /admin row buttons name what they act on (#1009). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { t } from "../lib/i18n/dict.ts";
import { ADMIN_NAME_MAX, adminTargetName } from "../lib/moderation.ts";

const none = { comment: null, shop: null, coffee: null };

test("adminTargetName: comment excerpt, shop or coffee name, null when the target is gone", () => {
  const cases = [
    [{ ...none, comment: { body: "  Great\n\ncoffee  " } }, "Great coffee"],
    [{ ...none, comment: { body: "a".repeat(ADMIN_NAME_MAX) } }, "a".repeat(ADMIN_NAME_MAX)],
    [{ ...none, comment: { body: "a".repeat(ADMIN_NAME_MAX + 1) } }, `${"a".repeat(ADMIN_NAME_MAX)}…`],
    [{ ...none, comment: { body: "☕️".repeat(5) + "😀".repeat(40) } }, `${"☕️".repeat(5)}${"😀".repeat(30)}…`],
    [{ ...none, comment: { body: "   " } }, null],
    [{ ...none, shop: { name: "Moni" } }, "Moni"],
    [{ ...none, coffee: { name: "Geisha" } }, "Geisha"],
    [none, null],
  ];
  for (const [report, want] of cases) assert.equal(adminTargetName(report), want, JSON.stringify(report));
});

test("each accessible name starts with the button's visible text (WCAG 2.5.3)", () => {
  for (const locale of ["zh-TW", "en"]) {
    for (const action of ["dismiss", "markActioned", "remove", "suspend", "unsuspend", "restore"]) {
      const named = t(locale, `admin.${action}Named`, { name: "X" });
      assert.ok(named.startsWith(t(locale, `admin.${action}`)), `${locale} ${action}: ${named}`);
    }
  }
});

test("every row action button on /admin has an accessible name", () => {
  const src = readFileSync(new URL("../components/admin/AdminScreen.tsx", import.meta.url), "utf8");
  for (const action of ["dismiss", "markActioned", "remove"]) {
    assert.ok(src.includes(`aria-label={label("admin.${action}Named", "admin.${action}Unnamed")}`), action);
  }
  assert.match(src, /aria-label=\{t\(locale, suspended \? "admin\.unsuspendNamed" : "admin\.suspendNamed", \{ name \}\)\}/);
  assert.match(src, /aria-label=\{t\(locale, "admin\.restoreNamed", \{ name: c\.name \}\)\}/);
  assert.match(src, /name=\{u\.displayName\}/);
  assert.match(src, /name=\{s\.name\}/);
});
