import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// Pages whose client component shows only a loading line until the session is
// known must say they need JavaScript when it never runs (#570).
const dashboardPages = readdirSync(new URL("../app/dashboard", import.meta.url), { recursive: true })
  .map((f) => f.replaceAll("\\", "/"))
  .filter((f) => f === "page.tsx" || f.endsWith("/page.tsx"))
  .map((f) => `app/dashboard/${f}`);
const pages = ["app/cart/page.tsx", "app/account/page.tsx", "app/admin/page.tsx", ...dashboardPages];

test("signed-in-only pages render the <noscript> notice", () => {
  assert.ok(dashboardPages.length >= 5, `found only ${dashboardPages.length} dashboard pages`);
  for (const p of pages) {
    const src = readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    assert.match(src, /<NeedsJs locale=\{locale\} \/>/, `${p} lacks <NeedsJs>`);
  }
});

test("NeedsJs is a <noscript>", () => {
  const src = readFileSync(new URL("../components/NeedsJs.tsx", import.meta.url), "utf8");
  assert.match(src, /<noscript>[\s\S]*common\.needsJs[\s\S]*<\/noscript>/);
});
