// The site header must fit a phone at 200% text size (WCAG 1.4.4 / 1.4.10, #751): Android's and
// desktop browsers' text-size settings scale `rem`, so the header's icon buttons are sized in px (they hold
// icons, not text) and the wordmark (a logo, exempt from text resize) is capped in px and by the viewport.
// The browser check itself ran with Playwright at 320 / 390 px × 100 / 150 / 200 % root font size.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ICON_BUTTON } from "../lib/ui.ts";

const root = new URL("..", import.meta.url).pathname;

test("icon buttons are 44 px whatever the text size", () => {
  assert.match(ICON_BUTTON, /\bh-\[44px\]/);
  assert.match(ICON_BUTTON, /\bw-\[44px\]/);
  assert.doesNotMatch(ICON_BUTTON, /\b(h|w|size)-11\b/);
});

test("the cart link widens the px-sized icon button", () => {
  const src = readFileSync(`${root}components/cart/CartLink.tsx`, "utf8");
  const m = src.match(/ICON_BUTTON\.replace\("([^"]+)"/);
  assert.ok(m, "CartLink derives its class from ICON_BUTTON");
  assert.ok(ICON_BUTTON.includes(m[1]), `ICON_BUTTON has no "${m[1]}" to replace`);
});

test("the header wordmark has no rem size", () => {
  const src = readFileSync(`${root}components/Wordmark.tsx`, "utf8");
  const md = src.match(/size === "md" \? "([^"]+)"/);
  assert.ok(md);
  assert.doesNotMatch(md[1], /rem|text-(xs|sm|base|lg|[0-9]?xl)\b/);
});
