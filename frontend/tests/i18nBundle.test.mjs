// Each visitor downloads one locale's messages (#697): nothing a "use client" module imports may reach
// lib/i18n/dict.ts (which registers both locales), and only the per-locale providers import a messages file.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const DICT = join(root, "lib/i18n/dict.ts");
const MESSAGES = [join(root, "lib/i18n/messages.zh-TW.ts"), join(root, "lib/i18n/messages.en.ts")];
const PROVIDERS = {
  [MESSAGES[0]]: join(root, "components/i18n/ZhTWMessages.tsx"),
  [MESSAGES[1]]: join(root, "components/i18n/EnMessages.tsx"),
};

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts") ? [p] : [];
  });
}

function resolveImport(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null; // a package
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

// Value imports only: `import type` / `export type` never reach the bundle.
function imports(file) {
  const src = readFileSync(file, "utf8");
  const specs = [];
  for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/gm)) {
    if (!m[2]) specs.push(m[3]);
  }
  for (const m of src.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) specs.push(m[1]);
  for (const m of src.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) specs.push(m[1]);
  return specs.map((s) => resolveImport(file, s)).filter(Boolean);
}

const files = ["app", "components", "lib"].flatMap((d) => sources(join(root, d)));
const clientEntries = files.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));

test("the walker finds client modules", () => {
  assert.ok(clientEntries.length > 30, `only ${clientEntries.length} client modules found`);
});

test("no client module reaches lib/i18n/dict.ts", () => {
  for (const entry of clientEntries) {
    const seen = new Map([[entry, null]]);
    const queue = [entry];
    while (queue.length) {
      const f = queue.shift();
      for (const dep of imports(f)) {
        if (seen.has(dep)) continue;
        seen.set(dep, f);
        if (dep === DICT) {
          const chain = [dep];
          for (let p = f; p; p = seen.get(p)) chain.push(p);
          assert.fail(`client module reaches dict.ts: ${chain.reverse().map((p) => relative(root, p)).join(" → ")}`);
        }
        queue.push(dep);
      }
    }
  }
});

test("only dict.ts and each locale's provider import a messages file", () => {
  for (const f of files) {
    for (const dep of imports(f)) {
      if (!MESSAGES.includes(dep) || f === DICT) continue;
      if (MESSAGES.includes(f)) continue; // en.ts imports the zh-TW type only
      assert.equal(f, PROVIDERS[dep], `${relative(root, f)} imports ${relative(root, dep)}`);
    }
  }
});

test("the root layout wraps the page in the per-locale messages", () => {
  const layout = readFileSync(join(root, "app/layout.tsx"), "utf8");
  assert.match(layout, /<LocaleMessages locale=\{locale\}>/);
});
