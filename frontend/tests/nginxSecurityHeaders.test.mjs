// nginx sends the baseline security headers on every response, its own errors
// included (#738): one snippet, included at server level and in each location
// that has an add_header of its own (which would otherwise drop the inherited ones).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const snippet = read("nginx/security-headers.conf");
const conf = read("nginx/nginx.conf");
const media = read("nginx/media.conf.template");
const compose = read("docker-compose.yml");
const INCLUDE = "include /etc/nginx/security-headers.conf;";
const strip = (s) => s.replace(/#.*$/gm, "");

/** Each `location … { … }` block (one level of nesting, as in these files). */
function locations(text) {
  const out = [];
  const re = /location\s+([^{]+)\{/g;
  for (let m; (m = re.exec(text)); ) {
    let depth = 1, i = re.lastIndex;
    for (; i < text.length && depth > 0; i++) depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
    out.push({ name: m[1].trim(), body: text.slice(re.lastIndex, i - 1) });
  }
  return out;
}

test("the snippet sets each header once, always, and hides the upstream copy", () => {
  const s = strip(snippet);
  for (const [name, value] of [
    ["X-Content-Type-Options", "nosniff"],
    ["Referrer-Policy", "strict-origin-when-cross-origin"],
    ["X-Frame-Options", "DENY"],
    ["Cross-Origin-Opener-Policy", "same-origin"],
  ]) {
    assert.match(s, new RegExp(`^add_header ${name} ${value} always;$`, "m"), name);
    assert.match(s, new RegExp(`^proxy_hide_header ${name};$`, "m"), `hide ${name}`);
  }
});

test("the server block includes the snippet before any location", () => {
  const c = strip(conf);
  const server = c.indexOf("server {");
  const inc = c.indexOf(INCLUDE, server);
  assert.ok(server >= 0 && inc > server && inc < c.indexOf("location", server));
});

test("every location with its own add_header or proxy_hide_header includes the snippet", () => {
  const blocks = [...locations(strip(conf)), ...locations(strip(media))];
  assert.ok(blocks.length >= 7);
  for (const { name, body } of blocks) {
    if (/\b(add_header|proxy_hide_header)\b/.test(body)) assert.ok(body.includes(INCLUDE), name);
  }
  // No location repeats a header the snippet already sends.
  for (const { name, body } of blocks) {
    assert.doesNotMatch(body, /add_header\s+(X-Content-Type-Options|Referrer-Policy|X-Frame-Options|Cross-Origin-Opener-Policy)\b/, name);
  }
});

test("compose mounts the snippet where nginx.conf includes it", () => {
  assert.match(compose, /- \.\/nginx\/security-headers\.conf:\/etc\/nginx\/security-headers\.conf:ro/);
});
