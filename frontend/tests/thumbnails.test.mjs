// Thumbnails and catalogue caching (#235). Run with `npm test`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CACHE_TAGS, CATALOGUE_REVALIDATE, catalogueFetchOptions } from "../lib/catalogueCache.ts";
import { MID_WIDTH, ORIGINAL_WIDTH, THUMB_WIDTH, midSize, midUrl, thumbSize, thumbSrcSet, thumbUrl } from "../lib/thumb.ts";

const SHOP = "0b6f9a5e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";

test("thumbUrl derives the thumbnail of our bucket's originals only", () => {
  const cases = [
    [`http://localhost/media/shops/${SHOP}/logo-0123456789abcdef01234567.jpg`, `http://localhost/media/shops/${SHOP}/logo-0123456789abcdef01234567.thumb.webp`],
    [`https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.webp`, `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.thumb.webp`],
    [`https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.png`, `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.thumb.webp`],
    [`https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.thumb.webp`, null],
    [`https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.jpg?v=2`, null],
    ["https://example.com/photo.jpg", null],
    [`https://example.com/other/${SHOP}/photo-89abcdef0123456789abcdef.jpg`, null],
    ["", null],
    [null, null],
    [undefined, null],
  ];
  for (const [input, want] of cases) assert.equal(thumbUrl(input), want, String(input));
});

test("thumbSize scales to 640 wide and never enlarges", () => {
  assert.deepEqual(thumbSize(2000, 1500), { width: THUMB_WIDTH, height: 480 });
  assert.deepEqual(thumbSize(1280, 1920), { width: THUMB_WIDTH, height: 960 });
  assert.deepEqual(thumbSize(500, 300), { width: 500, height: 300 });
  assert.deepEqual(thumbSize(640, 640), { width: 640, height: 640 });
  assert.deepEqual(thumbSize(4000, 1), { width: THUMB_WIDTH, height: 1 });
  assert.deepEqual(thumbSize(0, 10), { width: 0, height: 10 });
});

const OLD = `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.jpg`;
const NEW = `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdefm.jpg`;

test("midUrl exists only for keys carrying the mid-size marker (#698)", () => {
  const cases = [
    [NEW, `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdefm.mid.webp`],
    [OLD, null],
    [`https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdefm.mid.webp`, null],
    [`https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdefm.jpg?v=2`, null],
    ["https://example.com/photo-89abcdef0123456789abcdefm.jpg", null],
    ["", null],
    [null, null],
    [undefined, null],
  ];
  for (const [input, want] of cases) assert.equal(midUrl(input), want, String(input));
  // The marker doesn't hide the thumbnail.
  assert.equal(thumbUrl(NEW), `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdefm.thumb.webp`);
});

test("midSize scales to 1280 wide and is null for photos that need none", () => {
  assert.deepEqual(midSize(2000, 1500), { width: MID_WIDTH, height: 960 });
  assert.deepEqual(midSize(1600, 2400), { width: MID_WIDTH, height: 1920 });
  assert.deepEqual(midSize(4000, 1), { width: MID_WIDTH, height: 1 });
  assert.equal(midSize(1280, 960), null);
  assert.equal(midSize(800, 600), null);
  assert.equal(midSize(0, 10), null);
});

test("thumbSrcSet offers 640w / 1280w / 2000w, and 640w / 2000w for old photos", () => {
  assert.equal(
    thumbSrcSet(NEW),
    `${thumbUrl(NEW)} ${THUMB_WIDTH}w, ${midUrl(NEW)} ${MID_WIDTH}w, ${NEW} ${ORIGINAL_WIDTH}w`,
  );
  assert.equal(thumbSrcSet(OLD), `${thumbUrl(OLD)} ${THUMB_WIDTH}w, ${OLD} ${ORIGINAL_WIDTH}w`);
  assert.equal(thumbSrcSet("https://example.com/photo.jpg"), null);
  assert.equal(thumbSrcSet(null), null);
});

test("catalogue fetches revalidate every minute with their tags", () => {
  assert.equal(CATALOGUE_REVALIDATE, 60);
  assert.deepEqual(catalogueFetchOptions([CACHE_TAGS.home]), { revalidate: 60, tags: ["catalogue:home"] });
  assert.equal(new Set(Object.values(CACHE_TAGS)).size, Object.values(CACHE_TAGS).length);
});

function sources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

test("every image goes through <Picture>", () => {
  for (const file of [...sources("app"), ...sources("components")]) {
    if (file.endsWith(join("ui", "Picture.tsx"))) continue;
    assert.ok(!/<img[\s>]/.test(readFileSync(file, "utf8")), `${file} uses a plain <img>; use <Picture> from @/components/ui`);
  }
});

test("cached queries carry no viewer state", () => {
  const graphql = readFileSync("lib/graphql.ts", "utf8");
  const start = graphql.indexOf("export const catalogueClient");
  const body = graphql.slice(start, graphql.indexOf("\n", start));
  assert.ok(start > 0, "catalogueClient exists");
  assert.ok(!/credentials|Authorization|headers|next:/.test(body), "catalogueClient must not send cookies, tokens or per-visitor headers");
  assert.ok(body.includes('cache: "no-store"'), "the HTTP response is never cached, only the parsed answer (#361)");
});

test("cachedServerQuery caches the parsed answer, not the fetch (#361)", () => {
  const src = readFileSync("lib/serverQuery.ts", "utf8");
  const body = src.slice(src.indexOf("export function cachedServerQuery"));
  assert.match(body, /unstable_cache\(\(\) => query\(doc, vars, catalogueClient\)/);
  assert.ok(!/forwardingClient|headers\(\)/.test(body), "no per-visitor state inside the shared cache");
});

test("thumbSrcSet offers the thumbnail and the original, and nothing for foreign URLs (#696)", () => {
  const orig = `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.jpg`;
  const thumb = `https://cdn.monicafe.tw/coffees/${SHOP}/photo-89abcdef0123456789abcdef.thumb.webp`;
  assert.equal(thumbSrcSet(orig), `${thumb} ${THUMB_WIDTH}w, ${orig} ${ORIGINAL_WIDTH}w`);
  for (const bad of [thumb, "https://example.com/photo.jpg", "", null, undefined]) {
    assert.equal(thumbSrcSet(bad), null, String(bad));
  }
});

test("hero and banner pass sizes so phones get the thumbnail (#696)", () => {
  const gallery = readFileSync("components/coffees/PhotoGallery.tsx", "utf8");
  const shop = readFileSync("app/shops/[slug]/page.tsx", "utf8");
  assert.match(gallery, /sizes="\(min-width: 1024px\) 560px, 100vw"/);
  assert.match(shop, /<Picture src=\{shop\.bannerUrl\} sizes="100vw"/);
});
