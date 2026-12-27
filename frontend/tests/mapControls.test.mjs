// Leaflet's built-in controls are translated and the attribution flag is gone (#363). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DICTS, LOCALES } from "../lib/i18n/dict.ts";
import { MAP_CONTROL_KEYS, mapControlLabels } from "../lib/mapControls.ts";

test("map control labels exist in both locales and differ between them", () => {
  for (const key of Object.values(MAP_CONTROL_KEYS)) {
    for (const l of LOCALES) assert.ok(DICTS[l][key]?.trim(), `${l} ${key}`);
    assert.notEqual(DICTS["zh-TW"][key], DICTS.en[key], key);
  }
  const zh = mapControlLabels("zh-TW");
  const en = mapControlLabels("en");
  assert.equal(en.zoomIn, "Zoom in");
  assert.notEqual(zh.closePopup, en.closePopup);
});

test("every Leaflet map translates its zoom control and hides the attribution flag", () => {
  for (const file of ["../components/map/ShopMap.tsx", "../components/dashboard/LocationPicker.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /mapGestureOptions\(/, file); // zoomControl: false comes from the helper (#984)
    assert.match(src, /L\.control\.zoom\(/, file);
    assert.match(src, /zoomInTitle/, file);
    assert.match(src, /attributionControl\.setPrefix\(\s*'<a href="https:\/\/leafletjs\.com">Leaflet<\/a>'\s*\)/, file);
  }
  const map = readFileSync(new URL("../components/map/ShopMap.tsx", import.meta.url), "utf8");
  assert.match(map, /leaflet-popup-close-button/);
});

// #539: the touch hint (z-500) stays inside the map's own stacking context, below the sticky header.
test("the map wrapper isolates its layers", () => {
  for (const file of ["../components/map/ShopMap.tsx", "../components/dashboard/LocationPicker.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /className=\{?[`"]relative isolate overflow-hidden/, file);
  }
});

// #540: the map never uses the visitor's location, so its copy doesn't promise "near you".
test("map copy doesn't promise a nearby view", () => {
  for (const l of LOCALES) {
    for (const [k, v] of Object.entries(DICTS[l])) {
      if (k.startsWith("map.")) assert.doesNotMatch(v, /near you|nearby|附近/i, `${l} ${k}`);
    }
  }
});

// #910: a language switch keeps the picker mounted, so its labels are applied from effects keyed on them.
test("the location picker relabels its zoom buttons and pin", () => {
  const src = readFileSync(new URL("../components/dashboard/LocationPicker.tsx", import.meta.url), "utf8");
  assert.match(src, /zoom\.remove\(\);\s*\};\s*\}, \[zoomIn, zoomOut, status\]\);/);
  assert.match(src, /icon\.title = pinLabel;\s*\}, \[pinLabel\]\);/);
});

test("touch screens scroll the page with one finger on every map (#984)", async () => {
  const { mapGestureOptions } = await import("../lib/mapControls.ts");
  assert.deepEqual(mapGestureOptions(true), { zoomControl: false, scrollWheelZoom: false, dragging: false });
  assert.equal(mapGestureOptions(false).dragging, true);
  for (const file of ["../components/map/ShopMap.tsx", "../components/dashboard/LocationPicker.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /L\.map\(el\.current, mapGestureOptions\(L\.Browser\.mobile\)\)/, file);
    assert.match(src, /twoFingersLabel/, file);
  }
});

test("a map inside a disabled fieldset takes no new point (#984)", async () => {
  const { insideDisabledFieldset } = await import("../lib/mapControls.ts");
  const at = (match) => ({ closest: (sel) => (sel === "fieldset:disabled" && match ? {} : null) });
  assert.equal(insideDisabledFieldset(at(true)), true);
  assert.equal(insideDisabledFieldset(at(false)), false);
  assert.equal(insideDisabledFieldset(null), false);
  const src = readFileSync(new URL("../components/dashboard/LocationPicker.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/insideDisabledFieldset\(el\.current\)/g)?.length, 2, "click and dragend both check");
});

test("the two-finger hint never covers the zoom control (#984)", async () => {
  const { TOUCH_HINT_CLEARANCE } = await import("../lib/mapControls.ts");
  // leaflet.css is unlayered and beats a layered Tailwind utility unless it is important.
  assert.match(TOUCH_HINT_CLEARANCE, /^\[&_\.leaflet-top\]:top-\d+!$/);
  for (const file of ["../components/map/ShopMap.tsx", "../components/dashboard/LocationPicker.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /touch \? TOUCH_HINT_CLEARANCE/, file);
  }
});
