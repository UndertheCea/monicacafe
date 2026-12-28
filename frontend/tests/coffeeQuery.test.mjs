// /coffees sort param helpers (lib/coffeeQuery.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  SEARCH_MAX_CHARS,
  SORT_PARAMS,
  hasFiltersBesidesSearch,
  headerSearchValue,
  clearFiltersHref,
  filterFormKey,
  flavorNoteHref,
  parseInStockParam,
  parseSearchParam,
  parseSortParam,
  searchHref,
  sortForApi,
} from "../lib/coffeeQuery.ts";

test("parseSortParam accepts known values and falls back to newest", () => {
  const cases = [
    [undefined, ""],
    ["", ""],
    ["price_asc", "price_asc"],
    [" PRICE_DESC ", "price_desc"],
    ["discussed", "discussed"],
    [" Saved", "saved"],
    [["price_asc", "discussed"], "price_asc"],
    ["cheapest", ""],
    ["PRICE_ASC; DROP", ""],
  ];
  for (const [input, want] of cases) assert.equal(parseSortParam(input), want, JSON.stringify(input));
});

test("every sort param maps to a distinct API enum", () => {
  const apis = SORT_PARAMS.map(sortForApi);
  assert.deepEqual(apis, ["NEWEST", "PRICE_ASC", "PRICE_DESC", "MOST_DISCUSSED", "MOST_SAVED"]);
});

test("parseInStockParam only turns on for an explicit yes", () => {
  const cases = [
    [undefined, false],
    ["", false],
    ["1", true],
    ["on", true],
    [" TRUE ", true],
    ["0", false],
    ["false", false],
    [["1", "0"], true],
  ];
  for (const [input, want] of cases) assert.equal(parseInStockParam(input), want, JSON.stringify(input));
});

test("parseSearchParam trims, collapses and caps the search", () => {
  const cases = [
    [undefined, undefined],
    ["", undefined],
    ["   ", undefined],
    ["geisha", "geisha"],
    ["  耶加雪菲 \t  Geisha ", "耶加雪菲 Geisha"],
    [["淺焙", "深焙"], "淺焙"],
    ["100% a_b", "100% a_b"],
    ["a b c d e f g h i j", "a b c d e f g h"],
    // Control characters separate words; the API would refuse them (#469).
    ["\u0000", undefined],
    ["\u0007\u007f\u0085", undefined],
    ["a\u0007b", "a b"],
    ["\u0001geisha\u001f", "geisha"],
  ];
  for (const [input, want] of cases) assert.equal(parseSearchParam(input), want, JSON.stringify(input));
  // Capped by code points, not UTF-16 units, and never ends on a space.
  assert.equal(parseSearchParam("咖".repeat(150)), "咖".repeat(SEARCH_MAX_CHARS));
  // #1018: format characters go (as in the API's searchTerms); the ZWJ stays.
  assert.equal(parseSearchParam("\u200bGuji\u200e"), "Guji");
  assert.equal(parseSearchParam("Gu\u00adji \u2066Yirga\u2069"), "Guji Yirga");
  assert.equal(parseSearchParam("\ufeff"), undefined);
  assert.equal(parseSearchParam("👩\u200d🌾"), "👩\u200d🌾");
  assert.equal([...parseSearchParam("☕".repeat(120))].length, SEARCH_MAX_CHARS);
  assert.equal(parseSearchParam("a".repeat(99) + " bcd"), "a".repeat(99));
});

test("parseSearchParam caps after NFKC, like the API (#621)", () => {
  const expanded = parseSearchParam("㍻" + "a".repeat(99));
  assert.ok([...expanded].length <= SEARCH_MAX_CHARS);
  assert.ok(expanded.startsWith("平成"));
  assert.ok([...parseSearchParam("ﷺ".repeat(10))].length <= SEARCH_MAX_CHARS);
  assert.ok([...parseSearchParam("㎏".repeat(80))].length <= SEARCH_MAX_CHARS);
  assert.equal(parseSearchParam("ｃｏｆｆｅｅ"), "coffee");
  // Control characters still separate words after normalising.
  assert.equal(parseSearchParam("ｇｕｊｉ\u0000ｌｏｔ"), "guji lot");
});

test("searchHref builds the header search target", () => {
  assert.equal(searchHref(undefined), "/coffees");
  assert.equal(searchHref("   "), "/coffees");
  assert.equal(searchHref(" geisha "), "/coffees?q=geisha");
  assert.equal(searchHref("耶加雪菲 淺焙"), "/coffees?q=%E8%80%B6%E5%8A%A0%E9%9B%AA%E8%8F%B2+%E6%B7%BA%E7%84%99");
  assert.equal(searchHref("100% & a=b"), "/coffees?q=100%25+%26+a%3Db");
});

test("hasFiltersBesidesSearch ignores the keyword search and unset keys", () => {
  const cases = [
    [{}, false],
    [{ search: "geisha" }, false],
    [{ search: "geisha", roastLevel: undefined }, false],
    [{ roastLevel: "LIGHT" }, true],
    [{ search: "x", inStock: true }, true],
    [{ minAltitudeM: 1500 }, true],
    [{ maxBody: 2 }, true],
  ];
  for (const [input, want] of cases) assert.equal(hasFiltersBesidesSearch(input), want, JSON.stringify(input));
});

test("clearFiltersHref keeps only the search and sort", () => {
  const cases = [
    [[undefined, ""], "/coffees"],
    [["  ", ""], "/coffees"],
    [["耶加雪菲", ""], "/coffees?q=%E8%80%B6%E5%8A%A0%E9%9B%AA%E8%8F%B2"],
    [[undefined, "price_asc"], "/coffees?sort=price_asc"],
    [["kenya", "saved"], "/coffees?q=kenya&sort=saved"],
  ];
  for (const [[q, sort], want] of cases) assert.equal(clearFiltersHref(q, sort), want, JSON.stringify([q, sort]));
});

test("/coffees reads and offers only origin / variety / process / price / in stock (#166)", () => {
  const removed = ["roast", "brew", "flavor", "harvest", "acidity", "sweet", "body", "altitude"];
  const parser = readFileSync(new URL("../lib/coffeeFilters.ts", import.meta.url), "utf8");
  const sidebar = readFileSync(new URL("../components/coffees/FilterSidebar.tsx", import.meta.url), "utf8");
  for (const p of removed) {
    assert.ok(!parser.includes(`sp.${p}`) && !parser.includes(`"${p}"`), `parseCoffeeSearch reads ?${p}`);
    assert.ok(!sidebar.includes(`name="${p}"`), `the sidebar has a ${p} field`);
  }
  for (const p of ["origin", "variety", "process", "min", "max", "instock"]) {
    assert.ok(parser.includes(`${p}: "${p}"`), `parseCoffeeSearch ignores ?${p}`);
    assert.ok(sidebar.includes(`name="${p}"`), `the sidebar lacks ${p}`);
  }
});

test("parseIdParam keeps only UUIDs (lowercased); junk means no filter (#179)", async () => {
  const { parseIdParam } = await import("../lib/coffeeQuery.ts");
  const id = "00000000-0000-4000-8000-000000000201";
  const cases = [
    [id, id],
    [` ${id} `, id],
    ["0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D", "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"],
    [[id, "x"], id],
    [["x", id], undefined],
    ["not-a-uuid", undefined],
    [id.slice(0, 20), undefined],
    [`${id}x`, undefined],
    ["0a1b2c3d4e5f4a6b8c7d9e0f1a2b3c4d", undefined],
    ["", undefined],
    [undefined, undefined],
  ];
  for (const [input, want] of cases) assert.equal(parseIdParam(input), want, JSON.stringify(input));
});

test("priceRange reads a backwards range the right way round (#180)", async () => {
  const { priceRange } = await import("../lib/coffeeQuery.ts");
  const cases = [
    [[300, 900], { minPriceTwd: 300, maxPriceTwd: 900 }],
    [[900, 100], { minPriceTwd: 100, maxPriceTwd: 900 }],
    [[500, 500], { minPriceTwd: 500, maxPriceTwd: 500 }],
    // #400: a minimum of 0 is no filter; a maximum of 0 still is.
    [[0, 0], { maxPriceTwd: 0 }],
    [[0, undefined], {}],
    [[0, 500], { maxPriceTwd: 500 }],
    [[500, 0], { maxPriceTwd: 500 }],
    [[900, undefined], { minPriceTwd: 900 }],
    [[undefined, 100], { maxPriceTwd: 100 }],
    [[undefined, undefined], {}],
  ];
  for (const [[min, max], want] of cases) assert.deepEqual(priceRange(min, max), want, `${min}–${max}`);
});

test("flavorNoteHref searches /coffees for the note, encoded", () => {
  const cases = [
    ["茉莉花", "/coffees?q=%E8%8C%89%E8%8E%89%E8%8A%B1"],
    ["dark chocolate", "/coffees?q=dark+chocolate"],
    ["black & tan", "/coffees?q=black+%26+tan"],
    ["", "/coffees"],
  ];
  for (const [note, want] of cases) assert.equal(flavorNoteHref(note), want, note);
  for (const note of ["茉莉花", "dark chocolate", "black & tan"]) {
    const q = new URL(flavorNoteHref(note), "http://x").searchParams.get("q");
    assert.equal(parseSearchParam(q), note);
  }
});

test("filterFormKey changes with the filters and sort, not with their order (#492)", () => {
  const base = filterFormKey({ originCountryId: "a", search: "kenya" }, "price_asc");
  assert.equal(filterFormKey({ search: "kenya", originCountryId: "a" }, "price_asc"), base);
  assert.equal(filterFormKey({ search: "kenya", originCountryId: "a", varietyId: undefined }, "price_asc"), base);
  assert.notEqual(filterFormKey({ search: "kenya" }, "price_asc"), base); // origin chip removed
  assert.notEqual(filterFormKey({ originCountryId: "a", search: "kenya" }, ""), base); // sort changed
  assert.notEqual(filterFormKey({ originCountryId: "a", search: "kenya", inStock: true }, "price_asc"), base);
  assert.notEqual(filterFormKey({ minPriceTwd: 300 }, ""), filterFormKey({ maxPriceTwd: 300 }, ""));
  assert.equal(filterFormKey({}, ""), filterFormKey({ search: undefined }, ""));
});

test("headerSearchValue: the current search on /coffees only, from a string or URLSearchParams (#719)", () => {
  assert.equal(headerSearchValue("/coffees", "?q=e2e-menu"), "e2e-menu");
  assert.equal(headerSearchValue("/coffees", "q=%20geisha%20%20washed&page=2"), "geisha washed");
  assert.equal(headerSearchValue("/coffees", new URLSearchParams("q=ｅｔｈｉｏｐｉａ")), "ethiopia");
  assert.equal(headerSearchValue("/coffees", ""), "");
  assert.equal(headerSearchValue("/coffees", null), "");
  assert.equal(headerSearchValue("/shops", "?q=x"), "");
});

test("proxy hands the query string to the header's no-JS links, overwriting any sent by the browser (#719)", async () => {
  const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /headers\.set\(REQUEST_SEARCH_HEADER, request\.nextUrl\.search\)/);
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /get\(REQUEST_SEARCH_HEADER\)/);
});

test("price params fold full-width digits and thousands commas (#730)", async () => {
  const { parseCoffeeSearch } = await import("../lib/coffeeFilters.ts");
  const min = (v) => parseCoffeeSearch({ min: v }).filter.minPriceTwd;
  for (const v of ["１２００", "1,200", "１，２００", " 1200 ", "1200"]) assert.equal(min(v), 1200, v);
  for (const v of ["-1", "12.5", "1,2,,", "12,00", ",200", "1,200,", "12345678", "1 200", "abc", "+5"]) {
    assert.equal(min(v), undefined, v);
  }
  assert.equal(parseCoffeeSearch({ max: "１，５００" }).filter.maxPriceTwd, 1500);
});

test("the sidebar price fields are text inputs so full-width digits survive (#730)", () => {
  const sidebar = readFileSync(new URL("../components/coffees/FilterSidebar.tsx", import.meta.url), "utf8");
  assert.ok(!sidebar.includes('type="number"'), "a number input drops IME digits");
});
