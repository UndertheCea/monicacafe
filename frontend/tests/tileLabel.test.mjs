// The card tile's accessible name carries every printed line (#1020). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { tileLabel, tileLines } from "../lib/coffeeTile.ts";

test("tileLabel: name, then the non-blank lines in order", () => {
  const cases = [
    ["Kenya AA", tileLines({ variety: "SL28", process: "Washed", origin: "Nyeri · Kenya" }), "Kenya AA · SL28 · Washed · Nyeri · Kenya"],
    ["藝伎", tileLines({ variety: "Geisha", process: "日曬", origin: "巴拿馬" }), "藝伎 · Geisha · 日曬 · 巴拿馬"],
    ["Blend", ["", "  ", " Brazil "], "Blend · Brazil"],
    ["Ethiopia", ["Washed", "Ethiopia"], "Ethiopia · Washed"],
    ["House", [], "House"],
  ];
  for (const [name, lines, want] of cases) assert.equal(tileLabel(name, lines), want, name);
});

test("the card tile is labelled with its printed words", () => {
  const tile = readFileSync(new URL("../components/coffees/CoffeeTile.tsx", import.meta.url), "utf8");
  assert.match(tile, /aria-label=\{tileLabel\(name, lines\)\}/);
});
