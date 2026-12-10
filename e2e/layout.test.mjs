// #294: no page scrolls sideways on a phone (390 px wide, an iPhone 12 / 13 / 14). /map once rendered 404 px wide
// because a long shop name stretched a grid column; a shop with a very long unbroken name is created on purpose so
// the cards, the list and the dashboard have to cope with one.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { addCoffee, BASE_URL, launch, loaded, openShop, publish, READY, register, RUN, step } from "./lib.mjs";

const VIEWPORT = { width: 390, height: 844 };

let browser, ctx, page;
const slug = `layout-${RUN}`.toLowerCase();
// One long word with no spaces: the worst case for a card's first line and for the map list.
const shopName = `Gamma${"q1794".repeat(10)}${RUN}`;
let coffeePath;

before(async () => {
  browser = await launch();
  // bypassCSP: the 200% pass injects a style tag next to the nonce'd ones (#752).
  ctx = await browser.newContext({ baseURL: BASE_URL, viewport: VIEWPORT, bypassCSP: true });
  await ctx.addCookies([{ name: "locale", value: "en", url: BASE_URL }]);
  page = await ctx.newPage();
  await step(page, "layout-setup", async () => {
    await register(page, { name: `Layout ${RUN}`, email: `e2e-layout-${RUN}@example.com` });
    await openShop(page, { name: shopName, slug });
    // A Brazil natural (not addCoffee's defaults): nothing like the seeded 耶加雪菲 either (#507).
    const edit = await addCoffee(page, `Layout Natural ${RUN}`, { origin: "Brazil", process: "Natural", notes: "cocoa" });
    await publish(page, `Layout Natural ${RUN}`);
    coffeePath = edit.replace("/dashboard", "");
  });
});
after(() => browser?.close());

// [label, path (or a function returning it), the page is client-rendered: what its finished view shows (#542, #655)]
const pages = [
  ["home", "/"],
  ["coffees", "/coffees"],
  ["coffee page", () => coffeePath],
  ["shops", "/shops"],
  ["shop page", () => `/shops/${slug}`],
  ["map", "/map"],
  ["login", "/login"],
  ["register", "/register"],
  ["account", "/account", READY.account],
  ["dashboard", "/dashboard", READY.dashboard],
  ["shop profile", "/dashboard/shop", READY.shopProfile],
  ["new coffee", "/dashboard/coffees/new", READY.coffeeForm],
  ["cart", "/cart", READY.emptyCart],
];

// #752: the same pages with the text at 200% (WCAG 1.4.4 / 1.4.10), as Android's and desktop browsers' text-size
// settings do it: they scale the root font size, so anything sized in rem doubles. The header once grew to 471 px (#751).
const SIZES = [
  ["390 px", null],
  ["390 px, text at 200%", "html { font-size: 200% !important; }"],
];

for (const [size, css] of SIZES) {
  describe(`no horizontal scrolling at ${size}`, () => {
    for (const [label, path, client] of pages) {
      it(label, async () => {
        await step(page, `layout-${label}${css ? "-200" : ""}`, async () => {
          await page.goto(typeof path === "function" ? path() : path);
          await page.waitForLoadState("networkidle");
          if (client) await loaded(page, client);
          if (css) await page.addStyleTag({ content: css });
          const m = await page.evaluate(() => ({
            client: document.documentElement.clientWidth,
            scroll: document.documentElement.scrollWidth,
            // The widest elements that stick out past the viewport, to name the culprit in the failure message.
            wide: [...document.querySelectorAll("body *")]
              // Visible ones only: the closed header search field sits past the edge without widening the page.
              .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && el.checkVisibility())
              .slice(0, 5)
              .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`),
          }));
          assert.ok(
            m.scroll <= m.client,
            `${label} (${size}): page is ${m.scroll}px wide in a ${m.client}px viewport; sticking out: ${m.wide.join(" | ")}`,
          );
        });
      });
    }
  });
}
