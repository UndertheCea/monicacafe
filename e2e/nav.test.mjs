// The navigation drawer (#175, #185, #331): named for screen readers but with no visible heading, Home first, the
// language switch labelled, Esc closes it and focus goes back to the menu button. /menu (no JavaScript) has the same.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { gotoStyled, launch, newVisitor, step } from "./lib.mjs";

let browser;
before(async () => {
  browser = await launch();
});
after(() => browser?.close());

describe("navigation drawer", () => {
  it("opens from the keyboard, starts with Home, labels the language switch and closes on Esc", async () => {
    const { ctx, page } = await newVisitor(browser);
    try {
      await step(page, "nav-drawer", async () => {
        // Styled first: an unstyled page shows the sr-only heading for a reason this test isn't about (#1088).
        await gotoStyled(page, "/coffees");
        const button = page.getByRole("button", { name: "Open menu" });
        await button.focus();
        await page.keyboard.press("Enter");
        const dialog = page.getByRole("dialog", { name: "Site menu" });
        await dialog.waitFor();
        // The heading names the dialog but isn't shown (#331).
        const heading = dialog.getByRole("heading", { name: "Site menu" });
        const shown = await heading.evaluate((h) => ({
          width: h.getBoundingClientRect().width,
          position: getComputedStyle(h).position,
          className: h.className,
        }));
        assert.ok(shown.width <= 1, `heading is sr-only: ${JSON.stringify(shown)}`);
        assert.equal(await dialog.getByRole("navigation", { name: "Site menu" }).count(), 1);
        const first = dialog.getByRole("link").first();
        assert.equal(await first.textContent(), "Home");
        assert.equal(await first.getAttribute("href"), "/");
        const lang = dialog.getByRole("group", { name: "Language" });
        assert.equal(await lang.getByRole("button", { name: "中文 (switch language)" }).count(), 1);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await button.evaluate((b) => b === document.activeElement), true, "focus back on the menu button");
        await button.click();
        await dialog.getByRole("link", { name: "Home" }).click();
        await page.waitForURL((u) => u.pathname === "/");
        await dialog.waitFor({ state: "hidden" });
      });
      assert.deepEqual(page.errors, []);
    } finally {
      await ctx.close();
    }
  });

  it("/menu without JavaScript has Home first and the language label", async () => {
    const { ctx, page } = await newVisitor(browser, { javaScript: false });
    try {
      await step(page, "nav-menu-nojs", async () => {
        // From a page with a query, which the menu remembers (#416).
        await page.goto("/coffees?q=e2e-menu");
        await page.getByRole("link", { name: "Open menu" }).click();
        await page.waitForURL((u) => u.pathname === "/menu" && u.searchParams.get("from") === "/coffees?q=e2e-menu");
        const nav = page.getByRole("navigation", { name: "Site menu" });
        assert.equal(await nav.getByRole("link").first().textContent(), "Home");
        assert.equal(await nav.getByRole("group", { name: "Language" }).count(), 1);
        assert.equal(await page.getByRole("heading", { level: 1, name: "Site menu" }).count(), 1);
      });
      // The switch is a plain form post (#367) and goes back to the page the menu was opened from, query
      // included (#416), now in Chinese.
      await step(page, "nav-menu-nojs-language", async () => {
        await page.getByRole("button", { name: "中文 (switch language)" }).click();
        await page.waitForURL((u) => u.pathname === "/coffees" && u.searchParams.get("q") === "e2e-menu");
        assert.equal(await page.locator("html").getAttribute("lang"), "zh-TW");
      });
    } finally {
      await ctx.close();
    }
  });
});
