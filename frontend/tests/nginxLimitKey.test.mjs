// nginx's limit_req key (#626): IPv6 by /64 like the API's ratelimit.IPKey,
// IPv4 as is. Evaluates the `map $remote_addr $limit_key` regexes from
// nginx/nginx.conf in order, as nginx does (they're PCRE that JS reads the same).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const conf = readFileSync(new URL("../../nginx/nginx.conf", import.meta.url), "utf8");
const block = /map \$remote_addr \$limit_key \{([\s\S]*?)\n\s*\}/.exec(conf)?.[1] ?? "";
const rules = [...block.matchAll(/^\s*"~(.+)" "(.+)";$/gm)].map(([, re, out]) => ({ re: new RegExp(re), out }));

function limitKey(addr) {
  for (const { re, out } of rules) {
    const m = re.exec(addr);
    if (m) return out.replace(/\$(\w+)/g, (_, n) => m.groups[n]);
  }
  return `binary:${addr}`; // default $binary_remote_addr
}

// $remote_addr for an IPv6 address, as nginx's ngx_inet6_ntop prints it: lowercase,
// no leading zeros, the first longest run of ≥ 2 zero hextets as "::".
function ngxNtop(h) {
  let zero = -1, max = 1, n = 0, last = -1;
  for (let i = 0; i < 8; i++) {
    if (h[i]) {
      if (max < n) [zero, max] = [last, n];
      n = 0;
      continue;
    }
    if (n++ === 0) last = i;
  }
  if (max < n) [zero, max] = [last, n];
  const hex = (xs) => xs.map((x) => x.toString(16)).join(":");
  return zero < 0 ? hex(h) : `${hex(h.slice(0, zero))}::${hex(h.slice(zero + max))}`;
}

test("nginx keys every limit_req zone on the /64 map (#626)", () => {
  assert.equal(rules.length, 8);
  assert.match(block, /default \$binary_remote_addr;/);
  const zones = [...conf.matchAll(/limit_req_zone (\S+) zone=/g)].map((m) => m[1]);
  assert.ok(zones.length >= 3);
  for (const z of zones) assert.equal(z, "$limit_key");
});

test("nginx limit key: examples (#626)", () => {
  const cases = [
    ["2001:db8:1:2:a:b:c:d", "2001:db8:1:2:"],
    ["2001:db8:1:2::d", "2001:db8:1:2:"],
    ["2001:db8::a:b:c:d", "2001:db8:0:0:"],
    ["2001:db8:0:0:1::", "2001:db8:0:0:"], // same /64, zeros spelled out
    ["2001:db8:5::1", "2001:db8:5:0:"],
    ["2001::1:2:3:4:5", "2001:0:0:1:"],
    ["::1", "0:0:0:0:"],
    ["::", "0:0:0:0:"],
    ["::1:2:3:4:5:6", "0:0:1:2:"],
    ["203.0.113.7", "binary:203.0.113.7"],
    ["::ffff:203.0.113.7", "binary:::ffff:203.0.113.7"],
  ];
  for (const [addr, want] of cases) assert.equal(limitKey(addr), want, addr);
  assert.notEqual(limitKey("2001:db8:1:2::1"), limitKey("2001:db8:1:3::1"));
});

test("nginx limit key: every IPv6 address maps to its own /64 (#626)", () => {
  // Deterministic PRNG; hextets are mostly 0 so every "::" position comes up.
  let seed = 626;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = 0; i < 20000; i++) {
    const h = Array.from({ length: 8 }, () => (rnd() < 0.6 ? 0 : Math.floor(rnd() * 0x10000)));
    if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) continue; // IPv4-mapped: printed with dots
    const addr = ngxNtop(h);
    const want = h.slice(0, 4).map((x) => x.toString(16)).join(":") + ":";
    assert.equal(limitKey(addr), want, `${addr} (${h.join(",")})`);
  }
});
