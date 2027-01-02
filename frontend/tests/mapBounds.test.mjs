// The /map first view (#1096). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boundsPins } from "../lib/taiwan.ts";

test("boundsPins: pins inside Taiwan, or all of them when none is", () => {
  const taipei = { lat: 25.03, lng: 121.56 };
  const kinmen = { lat: 24.45, lng: 118.32 };
  const tokyo = { lat: 35.68, lng: 139.69 };
  const swapped = { lat: 121.56, lng: 25.03 };
  const cases = [
    [[], []],
    [[taipei, kinmen], [taipei, kinmen]],
    [[taipei, tokyo, kinmen, swapped], [taipei, kinmen]],
    [[tokyo, swapped], [tokyo, swapped]],
  ];
  for (const [pins, want] of cases) assert.deepEqual(boundsPins(pins), want, JSON.stringify(pins));
});
