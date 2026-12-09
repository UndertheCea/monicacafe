// nginx's access log records the path without the query string (#746): presigned
// upload URLs carry S3 signatures and ?q= carries visitors' search words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const conf = readFileSync(new URL("../../nginx/nginx.conf", import.meta.url), "utf8").replace(/(^|\s)#.*$/gm, "$1");

/** The log_format json … ; statement, its quoted pieces joined. */
function logFormat() {
  const m = conf.match(/log_format\s+json\s+escape=json\s+((?:'[^']*'\s*)+);/);
  assert.ok(m, "log_format json found");
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]).join("");
}

test("the access log never contains the query string", () => {
  const fmt = logFormat();
  for (const v of ["$request_uri", "$args", "$query_string", "$arg_", "$request\"", "$http_referer"]) {
    assert.ok(!fmt.includes(v), `log_format uses ${v}`);
  }
  assert.match(fmt, /"uri":"\$log_path"/);
  assert.match(fmt, /"referer":"\$log_referer"/);
});

test("$log_path is $request_uri cut at the first '?'", () => {
  const m = conf.match(/map\s+\$request_uri\s+\$log_path\s*\{([^}]*)\}/);
  assert.ok(m, "map $request_uri $log_path found");
  const rule = m[1].match(/"~\^\(\?<(\w+)>([^"]*)\)"\s+\$(\w+);/);
  assert.ok(rule, "regex rule found");
  assert.equal(rule[1], rule[3], "the captured group is the value");
  // nginx regexes are PCRE; this one is plain enough for a JS RegExp.
  const re = new RegExp(`^(?<${rule[1]}>${rule[2]})`);
  const cut = (u) => u.match(re).groups[rule[1]];
  assert.equal(cut("/media/ab/cd.webp?X-Amz-Signature=deadbeef&X-Amz-Credential=k"), "/media/ab/cd.webp");
  assert.equal(cut("/coffees?q=%E8%80%B6%E5%8A%A0"), "/coffees");
  assert.equal(cut("/graphql"), "/graphql");
  assert.equal(cut("/a%3Fb?c"), "/a%3Fb", "an encoded ? stays part of the path");
});

test("$log_referer drops the referring page's query and fragment", () => {
  const m = conf.match(/map\s+\$http_referer\s+\$log_referer\s*\{([^}]*)\}/);
  assert.ok(m, "map $http_referer $log_referer found");
  const rule = m[1].match(/"~\^\(\?<(\w+)>([^"]*)\)"\s+\$(\w+);/);
  assert.ok(rule && rule[1] === rule[3], "regex rule found");
  const re = new RegExp(`^(?<${rule[1]}>${rule[2]})`);
  const cut = (u) => u.match(re).groups[rule[1]];
  assert.equal(cut("https://monicafe.tw/coffees?q=geisha#top"), "https://monicafe.tw/coffees");
  assert.equal(cut("https://monicafe.tw/shops/x#c"), "https://monicafe.tw/shops/x");
  assert.equal(cut(""), "");
});

test("the json format is the only access log", () => {
  const logs = [...conf.matchAll(/access_log\s+([^;]+);/g)].map((m) => m[1].trim());
  for (const l of logs) assert.ok(l === "off" || / json$/.test(l), `access_log ${l}`);
});
