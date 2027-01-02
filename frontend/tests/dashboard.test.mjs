// Seller-form validation helpers (lib/dashboard/validate.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apiDetailsProblem,
  coffeeTextHasBadChars,
  coffeeDetailsDirty,
  coffeeDetailsPatch,
  coffeeDetailsProblem,
  filledOptionalCount,
  isOptionalProblem,
  inTaiwan,
  normaliseShopSlug,
  parseAltitude,
  parseCoords,
  invalidCoord,
  parseHarvestYear,
  parseFlavorNotes,
  parseWhole,
  shopProfileDirty,
  shopProfilePatch,
  shopProfileProblem,
  suggestSlug,
  variantProblems,
} from "../lib/dashboard/validate.ts";
import { taipeiYear } from "../lib/taipei.ts";

test("normaliseShopSlug mirrors the backend rule", () => {
  const cases = [
    ["mountain-roast", "mountain-roast"],
    ["  Mountain-Roast ", "mountain-roast"],
    // #936: full-width input from a zh-TW IME folds to ASCII.
    ["ｍｙ－ｓｈｏｐ", "my-shop"],
    ["ＭＹ－ＳＨＯＰ１", "my-shop1"],
    ["\u3000my-shop\u3000", "my-shop"],
    ["ab", null],
    ["a".repeat(49), null],
    ["double--hyphen", null],
    ["-leading", null],
    ["trailing-", null],
    ["山嵐", null],
    ["shop_1", null],
    ["roast42", "roast42"],
  ];
  for (const [input, want] of cases) assert.equal(normaliseShopSlug(input), want, input);
});

test("suggestSlug", () => {
  const cases = [
    ["Mountain Mist Roastery", "mountain-mist-roastery"],
    ["Café Lumière!", "cafe-lumiere"],
    ["山嵐烘焙", ""],
    ["山嵐 Roasters 台北", "roasters"],
  ];
  for (const [input, want] of cases) assert.equal(suggestSlug(input), want, input);
});

test("parseFlavorNotes", () => {
  assert.deepEqual(parseFlavorNotes("茉莉花, 柑橘、Jasmine，jasmine\n 蜂蜜 ,,"), ["茉莉花", "柑橘", "Jasmine", "蜂蜜"]);
  assert.deepEqual(parseFlavorNotes("  "), []);
  // One note once composed, as the API counts it (#1085).
  assert.deepEqual(parseFlavorNotes("Caf\u00e9, Cafe\u0301, cafe\u0301"), ["Caf\u00e9"]);
  assert.deepEqual(parseFlavorNotes("Cafe\u0301"), ["Caf\u00e9"]);
});

test("parseWhole rejects decimals and out-of-range values", () => {
  const cases = [
    ["450", 0, 10, null],
    ["450", 0, 1000, 450],
    ["0", 0, 1000, 0],
    ["0", 1, 1000, null],
    ["4.5", 0, 1000, null],
    ["-1", 0, 1000, null],
    ["", 0, 1000, null],
    [" 12 ", 0, 1000, 12],
    ["1e3", 0, 10000, null],
  ];
  for (const [s, min, max, want] of cases) assert.equal(parseWhole(s, min, max), want, `${s} in [${min},${max}]`);
});

test("parseWhole accepts grouped thousands and full-width digits (#464)", () => {
  for (const s of ["1,200", "1，200", "１２００", " 1,200 ", "1200"]) assert.equal(parseWhole(s, 0, 5000), 1200, s);
  for (const s of ["12.5", "1,2,,", "12,00", "-1", "+1", ",200", "1,200,", "1,2000", "1 200"]) assert.equal(parseWhole(s, 0, 5000), null, s);
});

test("variantProblems", () => {
  const ok = { grind: "WHOLE_BEAN", weightG: "200", priceTwd: "450", stock: "3" };
  const problems = variantProblems([
    ok,
    { ...ok, grind: "FINE" },
    { ...ok, weightG: "0" },
    { ...ok, weightG: "250", priceTwd: "4.5" },
    { ...ok, weightG: "300", stock: "-2" },
    { ...ok }, // duplicate of row 0
    { ...ok, weightG: "500", priceTwd: "0" }, // NT$0 can't be bought (#358)
    { ...ok, weightG: "1000", priceTwd: "1" },
  ]);
  assert.deepEqual([...problems.entries()], [
    [2, "weight"],
    [3, "price"],
    [4, "stock"],
    [5, "duplicate"],
    [6, "price"],
  ]);
});

const ROASTS = ["EXTRA_LIGHT", "LIGHT", "MEDIUM", "MEDIUM_DARK", "DARK"];
const baseCoffee = {
  name: "Kochere",
  description: "Floral",
  originCountryId: "o1",
  processingMethodId: "p1",
  varietyId: "v1",
  roastLevel: "LIGHT",
  flavorNotes: ["Jasmine", "Peach"],
  producer: "Kochere Washing Station",
  region: "Gedeo",
  altitudeMin: "1800",
  altitudeMax: "2100",
  brewMethod: "FILTER",
  harvestYear: "2024",
};

test("taipeiYear turns over at midnight in Taiwan, not UTC", () => {
  assert.equal(taipeiYear(new Date("2026-12-31T15:59:59Z")), 2026);
  assert.equal(taipeiYear(new Date("2026-12-31T16:00:00Z")), 2027);
});

test("parseHarvestYear: blank, 2000 to this year, else invalid", () => {
  const cases = [
    ["", null],
    ["  ", null],
    ["2000", 2000],
    [" 2025 ", 2025],
    ["2026", 2026],
    ["2027", "invalid"], // future crop
    ["1999", "invalid"],
    ["25", "invalid"],
    ["2025/26", "invalid"],
    ["2025.5", "invalid"],
  ];
  for (const [input, want] of cases) assert.equal(parseHarvestYear(input, 2026), want, input);
  // Default "latest" is this year in Taipei.
  assert.equal(parseHarvestYear(String(taipeiYear())), taipeiYear());
  assert.equal(parseHarvestYear(String(taipeiYear() + 1)), "invalid");
});

test("coffeeDetailsProblem", () => {
  const cases = [
    [{}, null],
    [{ name: "  " }, "required"],
    [{ originCountryId: "" }, "required"],
    [{ processingMethodId: "" }, "required"],
    [{ roastLevel: "BURNT" }, "required"],
    [{ roastLevel: "" }, null], // optional since #176
    [{ roastLevel: "EXTRA_LIGHT" }, null],
    [{ varietyId: null }, "variety"], // required since #176
    [{ varietyId: "" }, "variety"],
    [{ producer: "  " }, "producer"],
    [{ region: "" }, "region"],
    [{ name: "咖".repeat(121) }, "required"],
    [{ flavorNotes: Array.from({ length: 11 }, (_, i) => `n${i}`) }, "notes"],
    [{ flavorNotes: ["香".repeat(31)] }, "notes"],
    [{ flavorNotes: ["香".repeat(30)] }, null],
    [{ flavorNotes: [] }, "notesRequired"], // #181: at least one note
    [{ flavorNotes: ["柑橘"] }, null],
    [{ name: "" , flavorNotes: [] }, "required"], // the required basics are reported first
    [{ producer: "莊".repeat(100) }, null],
    [{ producer: "莊".repeat(101) }, "producer"],
    [{ region: "區".repeat(101) }, "region"],
    [{ altitudeMin: "", altitudeMax: "" }, "altitude"], // required since #176
    [{ altitudeMin: "", altitudeMax: "2000" }, "altitude"],
    [{ altitudeMin: "2200" }, "altitude"],
    [{ altitudeMin: "1,900", altitudeMax: "" }, null],
    [{ harvestYear: "" }, null],
    [{ harvestYear: "1999" }, "harvest"],
    [{ harvestYear: String(taipeiYear() + 1) }, "harvest"],
  ];
  for (const [patch, want] of cases) {
    assert.equal(coffeeDetailsProblem({ ...baseCoffee, ...patch }, ROASTS), want, JSON.stringify(patch));
  }
});

test("coffeeDetailsDirty counts cleared and unparseable fields as edits (#1021)", () => {
  const cases = [
    [{}, false],
    [{ altitudeMin: "1,800" }, false],
    [{ producer: " Kochere Washing Station " }, false],
    [{ altitudeMin: "18o0" }, true],
    [{ altitudeMax: "abc" }, true],
    [{ altitudeMin: "", altitudeMax: "" }, true],
    [{ harvestYear: "19" }, true],
    [{ harvestYear: "" }, true],
    [{ producer: "" }, true],
    [{ region: "  " }, true],
    [{ varietyId: null }, true],
    [{ name: "Kochere 2" }, true],
  ];
  for (const [edit, want] of cases) {
    assert.equal(coffeeDetailsDirty(baseCoffee, { ...baseCoffee, ...edit }), want, JSON.stringify(edit));
  }
});

test("coffeeDetailsPatch sends only changed fields", () => {
  const cases = [
    [{}, {}],
    [{ name: " Kochere " }, {}],
    [{ name: "Kochere G1" }, { name: "Kochere G1" }],
    [{ description: "Floral and bright" }, { description: "Floral and bright" }],
    [{ roastLevel: "MEDIUM", originCountryId: "o2" }, { roastLevel: "MEDIUM", originCountryId: "o2" }],
    [{ roastLevel: "" }, { clearRoastLevel: true }],
    [{ roastLevel: "EXTRA_LIGHT" }, { roastLevel: "EXTRA_LIGHT" }],
    [{ varietyId: "v2" }, { varietyId: "v2" }],
    [{ varietyId: null }, {}], // required: never cleared, left to coffeeDetailsProblem
    [{ flavorNotes: ["Peach", "Jasmine"] }, { flavorNotes: ["Peach", "Jasmine"] }],
    [{ flavorNotes: [] }, { flavorNotes: [] }],
    [{ producer: " Kochere Washing Station " }, {}],
    [{ producer: "" }, {}], // required: never cleared
    [{ region: " Gedeo " }, {}],
    [{ region: "Sidama" }, { region: "Sidama" }],
    [{ altitudeMin: "1,800", altitudeMax: " 2100" }, {}],
    [{ altitudeMax: "2200" }, { altitudeMinM: 1800, altitudeMaxM: 2200 }],
    [{ altitudeMin: "1900", altitudeMax: "" }, { altitudeMinM: 1900 }],
    [{ altitudeMin: "", altitudeMax: "" }, {}], // required: never cleared
    [{ altitudeMin: "", altitudeMax: "9" }, {}], // invalid: left to coffeeDetailsProblem
    [{ brewMethod: "FILTER" }, {}],
    [{ brewMethod: "OMNI" }, { brewMethod: "OMNI" }],
    [{ brewMethod: null }, { clearBrewMethod: true }],
    [{ brewMethod: "" }, { clearBrewMethod: true }],
    [{ harvestYear: " 2024 " }, {}],
    [{ harvestYear: "2025" }, { harvestYear: 2025 }],
    [{ harvestYear: "" }, { clearHarvestYear: true }],
    [{ harvestYear: "1999" }, {}], // invalid: left to coffeeDetailsProblem
  ];
  for (const [patch, want] of cases) {
    assert.deepEqual(coffeeDetailsPatch(baseCoffee, { ...baseCoffee, ...patch }), want, JSON.stringify(patch));
  }
  // Setting a variety on a coffee that had none.
  assert.deepEqual(coffeeDetailsPatch({ ...baseCoffee, varietyId: null }, { ...baseCoffee, varietyId: "v1" }), { varietyId: "v1" });
  // Setting a brew method on a coffee that had none; none → none sends nothing.
  assert.deepEqual(coffeeDetailsPatch({ ...baseCoffee, brewMethod: null }, { ...baseCoffee, brewMethod: "ESPRESSO" }), {
    brewMethod: "ESPRESSO",
  });
  assert.deepEqual(coffeeDetailsPatch({ ...baseCoffee, brewMethod: null }, { ...baseCoffee, brewMethod: "" }), {});
  // Setting a harvest year on a coffee that had none; none → none sends nothing.
  assert.deepEqual(coffeeDetailsPatch({ ...baseCoffee, harvestYear: "" }, { ...baseCoffee, harvestYear: "2023" }), {
    harvestYear: 2023,
  });
  assert.deepEqual(coffeeDetailsPatch({ ...baseCoffee, harvestYear: "" }, { ...baseCoffee, harvestYear: " " }), {});
});

test("parseCoords", () => {
  const cases = [
    ["", "", "empty"],
    ["  ", " ", "empty"],
    ["25.033", "", "invalid"],
    ["", "121.5654", "invalid"],
    ["abc", "121", "invalid"],
    ["25.0", "121.", "invalid"],
    ["91", "121", "invalid"],
    ["25", "-181", "invalid"],
    ["25.0339639", " 121.5644722 ", { lat: 25.033964, lng: 121.564472 }],
    ["-33.8688", "151.2093", { lat: -33.8688, lng: 151.2093 }],
    ["２５．０３３", "１２１．５６", { lat: 25.033, lng: 121.56 }],
    [" ２５．０３３ ", "121.56", { lat: 25.033, lng: 121.56 }],
    ["25,033", "121.56", "invalid"],
  ];
  for (const [lat, lng, want] of cases) assert.deepEqual(parseCoords(lat, lng), want, `${lat},${lng}`);
});

test("inTaiwan", () => {
  const cases = [
    [{ lat: 25.034, lng: 121.565 }, true], // Taipei 101
    [{ lat: 22.0, lng: 120.75 }, true], // Kenting
    [{ lat: 23.57, lng: 119.58 }, true], // Penghu
    [{ lat: 24.43, lng: 118.32 }, true], // Kinmen
    [{ lat: 26.16, lng: 119.95 }, true], // Matsu
    [{ lat: 35.68, lng: 139.69 }, false], // Tokyo
    [{ lat: 121.5, lng: 25.0 }, false], // swapped
    [{ lat: 0, lng: 0 }, false],
  ];
  for (const [c, want] of cases) assert.equal(inTaiwan(c), want, JSON.stringify(c));
});

const baseShop = { name: "山嵐烘焙", description: "", city: "台北市", lat: 25.03, lng: 121.56 };

test("shopProfileProblem", () => {
  const cases = [
    [{}, null],
    [{ name: " " }, "required"],
    [{ city: "" }, "required"],
    [{ name: "店".repeat(81) }, "name"],
    [{ description: "字".repeat(2001) }, "description"],
    [{ city: "市".repeat(41) }, "city"],
    [{ lat: null }, "coords"],
    [{ lat: null, lng: null }, null],
  ];
  for (const [patch, want] of cases) assert.equal(shopProfileProblem({ ...baseShop, ...patch }), want, JSON.stringify(patch));
});

test("shopProfilePatch", () => {
  const cases = [
    [{}, {}],
    [{ name: " 山嵐烘焙 " }, {}],
    [{ name: "山嵐", city: "新北市" }, { name: "山嵐", city: "新北市" }],
    [{ description: "淺焙專門" }, { description: "淺焙專門" }],
    [{ lat: 25.04 }, { lat: 25.04, lng: 121.56 }],
    [{ lng: 121.6 }, { lat: 25.03, lng: 121.6 }],
    [{ lat: null, lng: null }, { clearLocation: true }],
  ];
  for (const [patch, want] of cases) assert.deepEqual(shopProfilePatch(baseShop, { ...baseShop, ...patch }), want, JSON.stringify(patch));
  // First location for a shop that had none.
  assert.deepEqual(
    shopProfilePatch({ ...baseShop, lat: null, lng: null }, { ...baseShop, lat: 22.6, lng: 120.3 }),
    { lat: 22.6, lng: 120.3 },
  );
  // No saved location and none typed: nothing to clear.
  assert.deepEqual(shopProfilePatch({ ...baseShop, lat: null, lng: null }, { ...baseShop, lat: null, lng: null }), {});
});

test("parseAltitude mirrors validateAltitude", () => {
  const cases = [
    ["", "", { minM: null, maxM: null }],
    ["  ", " ", { minM: null, maxM: null }],
    ["1900", "", { minM: 1900, maxM: null }],
    ["1,800", "2,100", { minM: 1800, maxM: 2100 }],
    [" 0 ", "", { minM: 0, maxM: null }],
    ["2000", "2000", { minM: 2000, maxM: 2000 }],
    ["6000", "6000", { minM: 6000, maxM: 6000 }],
    ["", "2000", "invalid"],
    ["2000", "1800", "invalid"],
    ["6001", "", "invalid"],
    ["1000", "6001", "invalid"],
    ["-5", "", "invalid"],
    ["1800.5", "", "invalid"],
    ["abc", "", "invalid"],
    ["１８００", "２１００", { minM: 1800, maxM: 2100 }],
    ["1，800", "", { minM: 1800, maxM: null }],
    ["1,8,00", "", "invalid"],
    ["12,00", "", "invalid"],
    ["1 800", "", "invalid"],
    ["1000", "2 100", "invalid"],
  ];
  for (const [min, max, want] of cases) assert.deepEqual(parseAltitude(min, max), want, `${min}–${max}`);
});

test("apiDetailsProblem maps the API's field to a form message", () => {
  assert.equal(apiDetailsProblem("flavorNotes"), "notes");
  assert.equal(apiDetailsProblem("flavorNotes", 3), "notes");
  assert.equal(apiDetailsProblem("flavorNotes", 0), "notesRequired");
  assert.equal(apiDetailsProblem("altitudeMinM", 0), "altitude");
  assert.equal(apiDetailsProblem("altitudeMinM"), "altitude");
  assert.equal(apiDetailsProblem("altitudeMaxM"), "altitude");
  assert.equal(apiDetailsProblem("harvestYear"), "harvest");
  assert.equal(apiDetailsProblem("clearHarvestYear"), "harvest");
  assert.equal(apiDetailsProblem("producer"), "producer");
  assert.equal(apiDetailsProblem("region"), "region");
  assert.equal(apiDetailsProblem("varietyId"), "variety");
  assert.equal(apiDetailsProblem(undefined), "required");
});

test("filledOptionalCount counts the folded details (#182, #176)", () => {
  const none = { description: "", brewMethod: null, harvestYear: "" };
  const cases = [
    [{}, 0],
    [{ description: "   " }, 0], // blank text isn't filled
    [{ description: "Floral" }, 1],
    [{ brewMethod: "FILTER" }, 1],
    [{ harvestYear: "2025" }, 1],
    [{ description: "Floral", brewMethod: "OMNI", harvestYear: "2024" }, 3],
    [baseCoffee, 3], // the required details aren't in the fold
  ];
  for (const [patch, want] of cases) {
    assert.equal(filledOptionalCount({ ...none, ...patch }), want, JSON.stringify(patch));
  }
});

test("isOptionalProblem: only problems inside the fold open it", () => {
  for (const p of ["harvest"]) assert.equal(isOptionalProblem(p), true, p);
  for (const p of ["required", "variety", "producer", "region", "altitude", "notes", "notesRequired", null]) assert.equal(isOptionalProblem(p), false, String(p));
});

test("taipeiYear: footer year rolls over at 00:00 Taipei (#365)", () => {
  assert.equal(taipeiYear(new Date("2026-12-31T16:30:00Z")), 2027);
  assert.equal(taipeiYear(new Date("2026-12-31T15:59:00Z")), 2026);
});

test("coffeeTextHasBadChars: an API refusal of filled-in text with invisible characters (#499)", () => {
  const sent = { name: "Geisha​", description: "ok", producer: "Finca‮", region: "Huila", flavorNotes: ["jasmine", "pe​ach"] };
  assert.equal(coffeeTextHasBadChars("name", sent), true);
  assert.equal(coffeeTextHasBadChars("producer", sent), true);
  assert.equal(coffeeTextHasBadChars("flavorNotes", sent), true);
  assert.equal(coffeeTextHasBadChars("description", sent), false);
  assert.equal(coffeeTextHasBadChars("region", sent), false);
  // Fields that aren't free text, or weren't sent, never read as invisible characters.
  assert.equal(coffeeTextHasBadChars("originCountryId", sent), false);
  assert.equal(coffeeTextHasBadChars(undefined, sent), false);
  assert.equal(coffeeTextHasBadChars("name", {}), false);
  assert.equal(coffeeTextHasBadChars("flavorNotes", { flavorNotes: ["jasmine"] }), false);
  assert.equal(coffeeTextHasBadChars("description", { description: "line one\r\nline two\n" }), false);
  assert.equal(coffeeTextHasBadChars("description", { description: "line\u200b one" }), true);
});

test("coffeeDetailsPatch leaves a stored note with a comma alone until the box changes (#666)", () => {
  const before = { ...baseCoffee, flavorNotes: ["milk, dark", "Jasmine"] };
  const shown = parseFlavorNotes(before.flavorNotes.join(", "));
  assert.deepEqual(coffeeDetailsPatch(before, { ...before, flavorNotes: shown }), {});
  assert.deepEqual(coffeeDetailsPatch(before, { ...before, flavorNotes: [...shown, "Plum"] }).flavorNotes, [
    "milk",
    "dark",
    "Jasmine",
    "Plum",
  ]);
});

test("invalidCoord names the failing box, latitude first (#1035)", () => {
  const cases = [
    ["", "", null],
    ["25.03", "121.5", null],
    ["２５．０３", "１２１．５", null],
    ["25.03", "", "lng"],
    ["25.03", "121.5x", "lng"],
    ["25.03", "181", "lng"],
    ["", "121.5", "lat"],
    ["91", "121.5", "lat"],
    ["x", "y", "lat"],
  ];
  for (const [lat, lng, want] of cases) assert.equal(invalidCoord(lat, lng), want, `${lat},${lng}`);
});

test("length limits count the NFC-composed text, as the API does (#1050)", () => {
  const city = "e\u0301".repeat(40);
  assert.equal(shopProfileProblem({ ...baseShop, city }), null);
});

test("shopProfileDirty counts coordinates that don't parse as edits (#1097)", () => {
  const shop = { name: "Moni", description: "", city: "台中市", lat: null, lng: null };
  const cases = [
    ["", "", false],
    ["  ", "", false],
    ["25.033", "", true],
    ["", "121.56", true],
    ["25,033", "121.56", true],
  ];
  for (const [lat, lng, want] of cases) assert.equal(shopProfileDirty(shop, shop, lat, lng), want, `${lat}/${lng}`);
  assert.equal(shopProfileDirty(shop, { ...shop, lat: 25.033, lng: 121.56 }, "25.033", "121.56"), true);
  assert.equal(shopProfileDirty(shop, { ...shop, name: "Moni 2" }, "", ""), true);
});
