// A link that opens a new tab says so to screen readers (#1008). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("..", import.meta.url).pathname;
const walk = (dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : [],
  );

/** Each `target="_blank"` in the source: its line, and whether the new-tab hint comes with it. */
function newTabLinks(src) {
  const found = [];
  const line = (i) => src.slice(0, i).split("\n").length;
  // JSX: the hint sits between the element's opening and closing tags.
  for (const m of src.matchAll(/\btarget=(?:["']_blank["']|\{[^}]*_blank[^}]*\})/g)) {
    const open = [...src.slice(0, m.index).matchAll(/<([A-Za-z][\w.]*)/g)].pop();
    const end = open ? src.indexOf(`</${open[1]}>`, m.index) : -1;
    found.push({ line: line(m.index), hinted: end !== -1 && /\bnewTab\b/.test(src.slice(open.index, end)) });
  }
  // DOM APIs (ShopMap popups): `a.target = "_blank"`, then a hint element appended to that same node.
  for (const m of src.matchAll(/\b(\w+)\.target = ["']_blank["']/g)) {
    const rest = src.slice(m.index, m.index + 600);
    const hint = rest.match(/\b(\w+)\.textContent = newTab\b/);
    found.push({ line: line(m.index), hinted: !!hint && new RegExp(`\\b${m[1]}\\.append\\(${hint[1]}\\)`).test(rest) });
  }
  return found;
}

test("newTabLinks reads JSX and DOM links", () => {
  const hint = '<span className="sr-only">{t(locale, "common.newTab")}</span>';
  const cases = [
    [`<a href={u} target="_blank">Map${hint}</a>`, [true]],
    [`<Link href={u} target="_blank">View</Link>`, [false]],
    [`<a target="_blank">A</a>\n<a target="_blank">B${hint}</a>`, [false, true]],
    [`<a target={external ? "_blank" : undefined}>A</a>`, [false]],
    [`go.target = "_blank";\nhint.textContent = newTab;\ngo.append(hint);`, [true]],
    [`go.target = "_blank";\ngo.textContent = label;`, [false]],
  ];
  for (const [src, want] of cases) assert.deepEqual(newTabLinks(src).map((l) => l.hinted), want, src);
});

test("every link that opens a new tab says so (#1008)", () => {
  const links = ["app", "components"]
    .flatMap(walk)
    .flatMap((file) => newTabLinks(readFileSync(join(root, file), "utf8")).map((l) => ({ ...l, file })));
  assert.ok(links.length >= 5, "the scan finds the links");
  assert.deepEqual(
    links.filter((l) => !l.hinted).map((l) => `${l.file}:${l.line}`),
    [],
  );
});
