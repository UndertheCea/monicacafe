// Seller dashboard fields hold catalogue data, never the seller's own details (#720). Without autoComplete, Chrome
// reads name="name" / name="city" / name="region", ids and labels as personal-address fields and offers the
// seller's full name for "Coffee name" / "Shop name", their home city for "City", their county for "Region".
// Every dashboard <Input> sets autoComplete: "off" for catalogue data, email / current-password for sign-in.
// Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const dir = new URL("../components/dashboard/", import.meta.url).pathname;

/** Each `<Input …>` opening tag, with braces balanced so `onChange={(e) => …}` doesn't end it early. */
function inputTags(src) {
  const tags = [];
  for (const m of src.matchAll(/<Input\b/g)) {
    let depth = 0;
    let i = m.index;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push({ line: src.slice(0, m.index).split("\n").length, tag: src.slice(m.index, i + 1) });
  }
  return tags;
}

test("inputTags keeps arrow functions inside the tag", () => {
  const [t] = inputTags('<Input\n  onChange={(e) => set(e.target.value)}\n  autoComplete="off"\n/>');
  assert.match(t.tag, /autoComplete="off"/);
  assert.equal(t.line, 1);
});

test("every seller dashboard input sets autoComplete", () => {
  const offenders = [];
  let seen = 0;
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
    for (const { line, tag } of inputTags(readFileSync(join(dir, name), "utf8"))) {
      seen++;
      if (!/\bautoComplete=/.test(tag)) offenders.push(`components/dashboard/${name}:${line}`);
    }
  }
  assert.ok(seen > 20, `expected the dashboard forms' inputs, found ${seen}`);
  assert.deepEqual(offenders, []);
});

test("catalogue fields that look like personal ones are off", () => {
  const src = (f) => readFileSync(join(dir, f), "utf8");
  for (const [file, marker] of [
    ["NewCoffeeForm.tsx", 'name="name"'],
    ["CreateShopForm.tsx", 'name="city"'],
    ["CoffeeDetailsForm.tsx", "value={draft.name}"],
    ["ShopProfileForm.tsx", "value={city}"],
    ["ShopProfileForm.tsx", "value={name}"],
  ]) {
    const tag = inputTags(src(file)).find((t) => t.tag.includes(marker));
    assert.ok(tag, `${file}: no input with ${marker}`);
    assert.match(tag.tag, /autoComplete="off"/, `${file}:${tag.line}`);
  }
  for (const f of ["bind(\"region\")", "bind(\"producer\")"]) {
    const tag = inputTags(src("ProvenanceFields.tsx")).find((t) => t.tag.includes(f));
    assert.match(tag.tag, /autoComplete="off"/);
  }
});
