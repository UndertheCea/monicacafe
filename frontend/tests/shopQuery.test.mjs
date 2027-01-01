// /shops sort param helpers (lib/shopQuery.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CITY_MAX_CHARS, emptyLineupKey, SHOP_SORT_PARAMS, parseCityParam, parseShopSortParam, shopListHref, shopSortForApi } from "../lib/shopQuery.ts";

test("parseShopSortParam accepts known values and falls back to newest", () => {
  const cases = [
    [undefined, ""],
    ["", ""],
    ["name", "name"],
    [" COFFEES ", "coffees"],
    ["followers", "followers"],
    [["coffees", "name"], "coffees"],
    ["price_asc", ""], // a coffee sort isn't a shop sort
    ["name; DROP", ""],
  ];
  for (const [input, want] of cases) assert.equal(parseShopSortParam(input), want, JSON.stringify(input));
});

test("every shop sort param maps to a distinct API enum", () => {
  const apis = SHOP_SORT_PARAMS.map(shopSortForApi);
  assert.deepEqual(apis, ["NEWEST", "NAME", "MOST_COFFEES", "MOST_FOLLOWED"]);
  assert.equal(new Set(apis).size, SHOP_SORT_PARAMS.length);
});

test("shopListHref keeps search and sort, drops defaults", () => {
  const cases = [
    [{}, "/shops"],
    [{ q: "  ", sort: "" }, "/shops"],
    [{ sort: "name" }, "/shops?sort=name"],
    [{ q: "淺焙 roast" }, "/shops?q=%E6%B7%BA%E7%84%99+roast"],
    [{ q: " a&b ", sort: "coffees" }, "/shops?q=a%26b&sort=coffees"],
  ];
  for (const [input, want] of cases) assert.equal(shopListHref(input), want, JSON.stringify(input));
});

test("parseShopPagePages reads ?page and ?archive, defaulting to 1", async () => {
  const { parseShopPagePages } = await import("../lib/shopQuery.ts");
  const cases = [
    [{}, { page: 1, archive: 1 }],
    [{ page: "3" }, { page: 3, archive: 1 }],
    [{ archive: "2", page: "0" }, { page: 1, archive: 2 }],
    [{ page: "-4", archive: "x" }, { page: 1, archive: 1 }],
    [{ page: ["2", "5"], archive: "2.9" }, { page: 2, archive: 2 }],
    [{ roast: "DARK", q: "x" }, { page: 1, archive: 1 }],
    // #399: a huge page would make an offset GraphQL's Int refuses.
    [{ page: "99999999999999999999", archive: "10001" }, { page: 10000, archive: 10000 }],
  ];
  for (const [sp, want] of cases) assert.deepEqual(parseShopPagePages(sp), want, JSON.stringify(sp));
});

test("shopPageHref keeps the other list's page and drops page 1", async () => {
  const { shopPageHref } = await import("../lib/shopQuery.ts");
  const cases = [
    [{ page: 1, archive: 1 }, undefined, "/shops/beans"],
    [{ page: 2, archive: 1 }, undefined, "/shops/beans?page=2"],
    [{ page: 2, archive: 3 }, "archive", "/shops/beans?page=2&archive=3#archive"],
    [{ page: 1, archive: 2 }, "archive", "/shops/beans?archive=2#archive"],
    [{ page: 1, archive: 1 }, "archive", "/shops/beans#archive"],
  ];
  for (const [p, anchor, want] of cases) assert.equal(shopPageHref("beans", p, anchor), want, JSON.stringify(p));
});

test("parseCityParam keeps what the API accepts and drops the rest (#457)", () => {
  const cases = [
    [undefined, undefined],
    ["", undefined],
    ["   ", undefined],
    ["台中市", "台中市"],
    ["  台中市 ", "台中市"],
    ["New  Taipei", "New  Taipei"], // compared exactly by the store: not collapsed
    [["台南市", "高雄市"], "台南市"],
    ["市".repeat(CITY_MAX_CHARS), "市".repeat(CITY_MAX_CHARS)],
    ["市".repeat(CITY_MAX_CHARS + 1), undefined],
    ["a\u0000b", undefined],
    ["台北\n市", undefined],
  ];
  for (const [input, want] of cases) assert.equal(parseCityParam(input), want, JSON.stringify(input));
  assert.equal(CITY_MAX_CHARS, 40);
});

test("emptyLineupKey: archive total when loaded, else the published count (#729)", () => {
  const cases = [
    ["archive has coffees", 3, 3, 0, "shops.allSoldOut"],
    ["archive empty", 0, 0, 0, "shops.noCoffees"],
    ["archive failed, shop has published coffees", null, 2, 0, "shops.allSoldOut"],
    ["archive failed, nothing published", null, 0, 0, "shops.noCoffees"],
  ];
  for (const [name, archive, count, lineup, want] of cases) assert.equal(emptyLineupKey(archive, count, lineup), want, name);
});

test("canonicalShopSlug redirects only mis-cased or full-width slugs (#936)", async () => {
  const { canonicalShopSlug } = await import("../lib/shopQuery.ts");
  const cases = [
    ["my-shop", null],
    ["My-Shop", "my-shop"],
    ["MY-SHOP", "my-shop"],
    ["ｍｙ－ｓｈｏｐ", "my-shop"],
    ["AB", null],
    ["My--Shop", null],
    ["My Shop", null],
    ["%E0", null],
    // Next passes the param percent-encoded (#1080).
    [encodeURIComponent("ｍｙ－ｓｈｏｐ"), "my-shop"],
    ["My%2DShop", "my-shop"],
    ["my%2Dshop", "my-shop"],
    ["My%20Shop", null],
    ["", null],
  ];
  for (const [in_, want] of cases) assert.equal(canonicalShopSlug(in_), want, in_);
});

test("parseCityParam measures the NFC-composed city (#1050)", () => {
  const city = "e\u0301".repeat(CITY_MAX_CHARS);
  assert.equal(parseCityParam(city), city);
});

test("parseCityParam drops format characters except the zero-width joiner, as the API does (#1051)", () => {
  const cases = [
    ["\u200b", undefined],
    [" \u200b\ufeff ", undefined],
    ["\u200b 台中市\u200e", "台中市"],
    ["台\u200b中市", "台中市"],
    ["a\u200db", "a\u200db"],
    ["\u200b" + "a".repeat(CITY_MAX_CHARS), "a".repeat(CITY_MAX_CHARS)],
  ];
  for (const [input, want] of cases) assert.equal(parseCityParam(input), want, JSON.stringify(input));
});
