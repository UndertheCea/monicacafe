// Forced-colors mode (Windows High Contrast) drops box-shadows and forces backgrounds to the canvas colour.
// #723: rings (box-shadows) are redrawn as outlines there, and filled buttons get a border.
// Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as ui from "../lib/ui.ts";

const root = new URL("..", import.meta.url).pathname;
const css = readFileSync(join(root, "app", "globals.css"), "utf8");

function sources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}

function forcedBlock() {
  const start = css.indexOf("@media (forced-colors: active)");
  assert.ok(start >= 0, "globals.css has a forced-colors block");
  return { start, body: css.slice(start, css.indexOf("\n  }\n", start)) };
}

test("#723: every ring width in use is redrawn as an outline in forced-colors mode", () => {
  const { body } = forcedBlock();
  const widths = new Set();
  for (const file of [...sources(join(root, "app")), ...sources(join(root, "components")), join(root, "lib", "ui.ts")]) {
    for (const m of readFileSync(file, "utf8").matchAll(/(?<![\w:-])ring-(\d+)\b/g)) widths.add(m[1]);
  }
  assert.ok(widths.size > 0);
  for (const w of widths) {
    assert.match(body, new RegExp(`\\.ring-${w} \\{\\s*outline: ${w}px solid CanvasText;`), `ring-${w}`);
  }
});

test("#723: the forced-colors outlines come before :focus-visible, so the focus outline wins", () => {
  const { start } = forcedBlock();
  const focus = css.indexOf(":focus-visible {");
  assert.ok(focus > start);
});

test("#723: filled buttons get a border in forced-colors mode only", () => {
  for (const variant of ["primary", "danger"]) {
    const cls = ui.buttonClass({ variant }).split(" ");
    assert.ok(cls.includes("forced-colors:border"), variant);
    assert.ok(!cls.includes("border"), `${variant} has no border in normal mode`);
  }
});

// #724: marks drawn only as a filled background would vanish (backgrounds are forced to the canvas), so they opt out.
test("#724: map pins, the pending dot and the upload progress bar keep their ink in forced-colors mode", () => {
  const marks = {
    "components/map/ShopMap.tsx": /rounded-full bg-ink ring-2 ring-white forced-color-adjust-none/,
    "components/dashboard/LocationPicker.tsx": /rounded-full bg-ink ring-2 ring-white forced-color-adjust-none/,
    "components/LinkPending.tsx": /rounded-full bg-ink[^"`]*forced-color-adjust-none/,
    "components/dashboard/ImageUploader.tsx": /role="progressbar"[\s\S]*?className="[^"]*bg-line forced-color-adjust-none"/,
  };
  for (const [file, re] of Object.entries(marks)) {
    assert.match(readFileSync(join(root, file), "utf8"), re, file);
  }
});
