// Share-card metadata helpers (lib/seo.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  absoluteUrl,
  coffeeJsonLd,
  DEFAULT_SHARE_IMAGE,
  errorPageMetadata,
  listingCanonicalPath,
  listingRobots,
  serializeJsonLd,
  shareDescription,
  shareMetadata,
  shopJsonLd,
  shopCoffeesJsonLd,
} from "../lib/seo.ts";

const base = "https://moni.cafe";

test("absoluteUrl resolves relative paths and rejects non-http schemes", () => {
  const cases = [
    ["/coffees/abc", "https://moni.cafe/coffees/abc"],
    ["https://cdn.example/media/x.jpg", "https://cdn.example/media/x.jpg"],
    ["media/x.png", "https://moni.cafe/media/x.png"],
    ["javascript:alert(1)", null],
    ["data:image/png;base64,AAAA", null],
  ];
  for (const [src, want] of cases) assert.equal(absoluteUrl(src, base), want, src);
});

test("absoluteUrl keeps the path prefix of the base for root-relative paths (#528)", () => {
  const cases = [
    ["/shops/a", "https://x.com/tw", "https://x.com/tw/shops/a"],
    ["/shops/a", "https://x.com", "https://x.com/shops/a"],
    ["/shops/a", "https://x.com/", "https://x.com/shops/a"],
    ["/shops/a", "https://x.com/tw/", "https://x.com/tw/shops/a"],
    ["/shops/a?page=2", "https://x.com/tw", "https://x.com/tw/shops/a?page=2"],
    ["//evil.com/x", "https://x.com/tw", "https://evil.com/x"],
    ["https://cdn.example/m.jpg", "https://x.com/tw", "https://cdn.example/m.jpg"],
    ["javascript:alert(1)", "https://x.com/tw", null],
  ];
  for (const [src, b, want] of cases) assert.equal(absoluteUrl(src, b), want, `${src} on ${b}`);
});

test("shareDescription collapses whitespace and cuts at 160 characters", () => {
  assert.equal(shareDescription("  花香\n\n 明亮  "), "花香 明亮");
  const long = "咖".repeat(200);
  const got = shareDescription(long);
  assert.equal([...got].length, 160);
  assert.ok(got.endsWith("…"));
  assert.equal(shareDescription("x".repeat(160)), "x".repeat(160));
});

test("shareMetadata: canonical, locales and the first usable image", () => {
  const m = shareMetadata({
    base,
    path: "/coffees/abc",
    title: "Yirgacheffe · Moni Roasters",
    description: "Floral",
    images: [null, "", "javascript:x", "/media/coffees/1.jpg", "/media/coffees/2.jpg"],
    locale: "zh-TW",
  });
  assert.equal(m.alternates.canonical, "https://moni.cafe/coffees/abc");
  assert.equal(m.openGraph.url, "https://moni.cafe/coffees/abc");
  assert.equal(m.openGraph.locale, "zh_TW");
  assert.deepEqual(m.openGraph.alternateLocale, ["en_US"]);
  assert.deepEqual(m.openGraph.images, [{ url: "https://moni.cafe/media/coffees/1.jpg", alt: "Yirgacheffe · Moni Roasters" }]);
  assert.equal(m.twitter.card, "summary_large_image");
});

test("shareMetadata without a usable image falls back to the site's share picture (#758)", () => {
  const m = shareMetadata({ base, path: "/shops/moni", title: "Moni", description: "", images: [null, "javascript:x"], locale: "en" });
  assert.equal(m.openGraph.locale, "en_US");
  assert.deepEqual(m.openGraph.images, [{ url: "https://moni.cafe/share.png", alt: "Moni", width: 1200, height: 630 }]);
  assert.deepEqual(m.twitter.images, ["https://moni.cafe/share.png"]);
  assert.equal(m.twitter.card, "summary_large_image");
  // A path prefix in SITE_URL is kept.
  const p = shareMetadata({ base: "https://x.com/tw", path: "/", title: "M", description: "", images: [], locale: "zh-TW" });
  assert.equal(p.openGraph.images[0].url, "https://x.com/tw/share.png");
});

test("the default share picture exists at its stated size", () => {
  const png = readFileSync(new URL("../public" + DEFAULT_SHARE_IMAGE.path, import.meta.url));
  assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
  assert.equal(png.readUInt32BE(16), DEFAULT_SHARE_IMAGE.width);
  assert.equal(png.readUInt32BE(20), DEFAULT_SHARE_IMAGE.height);
  assert.ok(png.length < 300_000, "small enough for every crawler");
});

const coffee = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "耶加雪菲 Kochere",
  description: "  柑橘\n 花香  ",
  imageUrls: ["/media/coffees/a.jpg", "javascript:alert(1)"],
  shop: { name: "山小烘焙" },
  variants: [
    { priceTwd: 450, weightG: 200, stock: 0, isAvailable: true },
    { priceTwd: 800, weightG: 200, stock: 3, isAvailable: true },
    { priceTwd: 100, weightG: 200, stock: 9, isAvailable: false },
  ],
};

test("coffeeJsonLd describes the product and an aggregate TWD offer over the in-stock options", () => {
  const ld = coffeeJsonLd(coffee, base);
  assert.equal(ld["@type"], "Product");
  assert.equal(ld.url, `${base}/coffees/${coffee.id}`);
  assert.equal(ld.name, coffee.name);
  assert.equal(ld.description, "柑橘 花香");
  assert.deepEqual(ld.image, [`${base}/media/coffees/a.jpg`]);
  assert.deepEqual(ld.brand, { "@type": "Brand", name: "山小烘焙" });
  assert.deepEqual(ld.offers, {
    "@type": "Offer",
    price: 800, // the NT$450 option has no stock and the NT$100 one is unavailable: neither is offered
    priceCurrency: "TWD",
    availability: "https://schema.org/InStock",
    url: `${base}/coffees/${coffee.id}`,
    itemCondition: "https://schema.org/NewCondition",
    seller: { "@type": "Organization", name: "山小烘焙" },
  });
});

test("coffeeJsonLd offers follow the page: in-stock options only, else the rest as OutOfStock (#349)", () => {
  const o = (variants) => coffeeJsonLd({ ...coffee, variants }, base).offers;
  const mixed = o([
    { priceTwd: 300, weightG: 100, stock: 0, isAvailable: true },
    { priceTwd: 600, weightG: 200, stock: 5, isAvailable: true },
  ]);
  assert.equal(mixed["@type"], "Offer");
  assert.equal(mixed.price, 600);
  assert.equal(mixed.availability, "https://schema.org/InStock");
  const soldOut = o([
    { priceTwd: 300, weightG: 100, stock: 0, isAvailable: true },
    { priceTwd: 600, weightG: 200, stock: 0, isAvailable: true },
    { priceTwd: 100, weightG: 200, stock: 9, isAvailable: false },
  ]);
  assert.equal(soldOut.availability, "https://schema.org/OutOfStock");
  assert.equal(soldOut.lowPrice, 300);
  assert.equal(soldOut.highPrice, 600);
  assert.equal(soldOut.offerCount, 2);
});

test("coffeeJsonLd: no usable price → null; one price → Offer; several → AggregateOffer (#740)", () => {
  const v = (priceTwd, stock = 5, isAvailable = true) => ({ priceTwd, weightG: 200, stock, isAvailable });
  const ld = (variants) => coffeeJsonLd({ ...coffee, variants }, base);
  assert.equal(ld([]), null);
  assert.equal(ld([v(0)]), null);
  const one = ld([v(500)]).offers;
  assert.equal(one["@type"], "Offer");
  assert.equal(one.price, 500);
  assert.equal(one.priceCurrency, "TWD");
  const same = ld([v(500), v(500)]).offers;
  assert.equal(same["@type"], "Offer");
  assert.equal(same.price, 500);
  const two = ld([v(500), v(900)]).offers;
  assert.equal(two["@type"], "AggregateOffer");
  assert.equal(two.lowPrice, 500);
  assert.equal(two.highPrice, 900);
  assert.equal(two.offerCount, 2);
  for (const o of [one, same, two]) {
    assert.equal(o.itemCondition, "https://schema.org/NewCondition");
    assert.deepEqual(o.seller, { "@type": "Organization", name: "山小烘焙" });
  }
});

test("JSON-LD @id values carry fragments so Product and Store don't collide with the page URL (#740)", () => {
  const p = coffeeJsonLd(coffee, base);
  assert.equal(p["@id"], `${base}/coffees/${coffee.id}#product`);
  assert.equal(p.url, `${base}/coffees/${coffee.id}`);
  const s = shopJsonLd(shop, base);
  assert.equal(s["@id"], "https://moni.cafe/shops/moon-roast#store");
  assert.equal(s.url, "https://moni.cafe/shops/moon-roast");
});

test("coffeeJsonLd: sold out, no options, no photos", () => {
  const soldOut = coffeeJsonLd({ ...coffee, variants: [{ priceTwd: 500, weightG: 200, stock: 0, isAvailable: true }] }, base);
  assert.equal(soldOut.offers.availability, "https://schema.org/OutOfStock");
  const allOff = coffeeJsonLd({ ...coffee, variants: [{ priceTwd: 500, weightG: 200, stock: 4, isAvailable: false }] }, base);
  assert.equal(allOff.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(allOff.offers.price, 500);
  const bare = coffeeJsonLd({ ...coffee, description: " ", imageUrls: [] }, base);
  assert.equal(bare.image, undefined);
  assert.equal(bare.description, undefined);
  assert.equal(coffeeJsonLd({ ...coffee, variants: [] }, base), null);
});

test("serializeJsonLd can't be broken out of by seller text", () => {
  const evil = { name: "</script><script>alert(1)</script><!-- & \u2028" };
  const out = serializeJsonLd(evil);
  assert.ok(!/[<>&\u2028\u2029]/.test(out), out);
  assert.deepEqual(JSON.parse(out), evil);
});

const shop = {
  slug: "moon-roast",
  name: "月光烘焙",
  description: "  台中的小烘豆室\n\n手工烘焙  ",
  logoUrl: "/media/shops/1/logo.png",
  bannerUrl: "https://moni.cafe/media/shops/1/banner.jpg",
  city: "台中市",
  lat: 24.1477,
  lng: 120.6736,
};

test("shopJsonLd describes a Store in Taiwan with geo and the listed coffees", () => {
  const ld = shopJsonLd(shop, base);
  assert.equal(ld["@type"], "Store");
  assert.equal(ld.url, "https://moni.cafe/shops/moon-roast");
  assert.equal(ld.description, "台中的小烘豆室 手工烘焙");
  assert.equal(ld.logo, "https://moni.cafe/media/shops/1/logo.png");
  assert.deepEqual(ld.image, ["https://moni.cafe/media/shops/1/banner.jpg", "https://moni.cafe/media/shops/1/logo.png"]);
  assert.deepEqual(ld.address, { "@type": "PostalAddress", addressCountry: "TW", addressLocality: "台中市" });
  assert.deepEqual(ld.geo, { "@type": "GeoCoordinates", latitude: 24.1477, longitude: 120.6736 });
  assert.equal(ld.hasMap, "https://www.google.com/maps/search/?api=1&query=24.1477%2C120.6736");
  assert.equal(ld.hasOfferCatalog, undefined);
});

test("shopCoffeesJsonLd lists coffees as an ItemList without offers (#355)", () => {
  const coffees = [{ id: "c1", name: "耶加雪菲" }, { id: "c2", name: "Kenya AA" }];
  const ld = shopCoffeesJsonLd(coffees, base);
  assert.equal(ld["@type"], "ItemList");
  assert.deepEqual(ld.itemListElement, [
    { "@type": "ListItem", position: 1, url: "https://moni.cafe/coffees/c1", name: "耶加雪菲" },
    { "@type": "ListItem", position: 2, url: "https://moni.cafe/coffees/c2", name: "Kenya AA" },
  ]);
  // page 2 of a 12-per-page list continues the numbering
  assert.deepEqual(shopCoffeesJsonLd(coffees, base, 12).itemListElement.map((i) => i.position), [13, 14]);
  assert.deepEqual(shopCoffeesJsonLd(coffees, base, -3).itemListElement.map((i) => i.position), [1, 2]);
  assert.equal(shopCoffeesJsonLd([], base), null);
  assert.ok(!serializeJsonLd(shopCoffeesJsonLd([{ id: "c1", name: "</script>" }], base)).includes("<"));
});

test("shopJsonLd leaves out what the shop doesn't have", () => {
  const cases = [
    { name: "no coords", patch: { lat: null, lng: null }, absent: ["geo", "hasMap"] },
    { name: "one coord", patch: { lat: 24.1, lng: undefined }, absent: ["geo", "hasMap"] },
    { name: "out of range", patch: { lat: 124.1, lng: 120 }, absent: ["geo", "hasMap"] },
    { name: "no images", patch: { logoUrl: null, bannerUrl: null }, absent: ["logo", "image"] },
    { name: "bad image scheme", patch: { logoUrl: "javascript:alert(1)", bannerUrl: null }, absent: ["logo", "image"] },
    { name: "no description", patch: { description: "   " }, absent: ["description"] },
  ];
  for (const c of cases) {
    const ld = shopJsonLd({ ...shop, ...c.patch }, base);
    for (const key of c.absent) assert.equal(ld[key], undefined, `${c.name}: ${key}`);
  }
  const noCity = shopJsonLd({ ...shop, city: "" }, base);
  assert.deepEqual(noCity.address, { "@type": "PostalAddress", addressCountry: "TW" });
});

test("shopJsonLd output stays inside its script element", () => {
  const out = serializeJsonLd(shopJsonLd({ ...shop, name: "</script><script>alert(1)</script>" }, base));
  assert.ok(!out.includes("<"), out);
});

test("listingCanonicalPath keeps only the page number (#195)", () => {
  const cases = [
    ["/coffees", 1, "/coffees"],
    ["/coffees", 2, "/coffees?page=2"],
    ["/shops", 13, "/shops?page=13"],
    ["/shops", 0, "/shops"],
    ["/shops", -3, "/shops"],
    ["/coffees", Number.NaN, "/coffees"],
    ["/coffees", 2.5, "/coffees"],
    ["/coffees", Infinity, "/coffees"],
  ];
  for (const [base, page, want] of cases) assert.equal(listingCanonicalPath(base, page), want, `${base} ${page}`);
});

test("listingCanonicalPath: a filtered, sorted or searched listing canonicalises to the bare path (#765)", () => {
  assert.equal(listingCanonicalPath("/coffees", 2, true), "/coffees");
  assert.equal(listingCanonicalPath("/shops", 5, true), "/shops");
  assert.equal(listingCanonicalPath("/coffees", 1, true), "/coffees");
  assert.equal(listingCanonicalPath("/coffees", 2, false), "/coffees?page=2");
  assert.equal(listingCanonicalPath("/shops", 3), "/shops?page=3");
});

test("listing pages tell listingCanonicalPath when filters, sort or search are active (#765)", () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(read("app/coffees/page.tsx"), /listingCanonicalPath\("\/coffees", page, Object\.keys\(filter\)\.length > 0 \|\| parsed\.sort !== ""\)/);
  assert.match(read("app/shops/page.tsx"), /listingCanonicalPath\("\/shops", page, Boolean\(q \|\| city \|\| sort\)\)/);
});

test("listingRobots: keyword-search results are noindex, follow; plain listings are left alone (#195)", () => {
  for (const q of [undefined, null, "", "   "]) assert.equal(listingRobots(q), undefined, JSON.stringify(q));
  assert.deepEqual(listingRobots("geisha"), { index: false, follow: true });
  // #402: a page past the end of the list is noindex too, search or not.
  assert.deepEqual(listingRobots(undefined, true), { index: false, follow: true });
  assert.deepEqual(listingRobots("geisha", true), { index: false, follow: true });
  assert.equal(listingRobots(null, false), undefined);
});

test("listing pages pass the past-the-end check to listingRobots (#402)", () => {
  const root = new URL("..", import.meta.url).pathname;
  for (const f of ["app/coffees/page.tsx", "app/shops/page.tsx", "app/shops/[slug]/page.tsx"]) {
    const src = readFileSync(root + f, "utf8");
    assert.match(src, /listingRobots\([^;]*?(pastEnd|coffeesPastEnd|beyondEnd)/, f);
  }
});

test("home and listing pages build their share card with shareMetadata (#195)", () => {
  const root = new URL("..", import.meta.url).pathname;
  for (const f of ["app/page.tsx", "app/coffees/page.tsx", "app/shops/page.tsx", "app/map/page.tsx"]) {
    const src = readFileSync(root + f, "utf8");
    assert.match(src, /export async function generateMetadata/, f);
    assert.match(src, /shareMetadata\(/, f);
  }
  for (const f of ["app/coffees/page.tsx", "app/shops/page.tsx"]) {
    const src = readFileSync(root + f, "utf8");
    assert.match(src, /listingCanonicalPath\(/, f);
    assert.match(src, /robots: listingRobots\(/, f);
  }
});

test("errorPageMetadata keeps the title and blocks indexing", () => {
  assert.deepEqual(errorPageMetadata("Coffees"), { title: "Coffees", robots: { index: false, follow: true } });
});

test("listingRobots: a list that failed to load is noindex, follow (#426)", () => {
  assert.deepEqual(listingRobots(undefined, false, true), { index: false, follow: true });
  assert.deepEqual(listingRobots(null, false, true), { index: false, follow: true });
  assert.equal(listingRobots(undefined, false, false), undefined);
});

test("listing pages pass a failed load to listingRobots (#426)", () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(read("app/coffees/page.tsx"), /listingRobots\(filter\.search, status\.pastEnd, status\.failed\)/);
  assert.match(read("app/shops/page.tsx"), /listingRobots\(q \?\? city, pastEnd, failed\)/);
  assert.match(read("app/map/page.tsx"), /listingRobots\(null, false, failed\)/);
});

test("shareMetadata uses the fallback only when the description is blank (#459)", () => {
  const input = { base, path: "/shops/moni", title: "Moni", images: [null], locale: "en", fallback: "Fallback text" };
  for (const description of ["", "  \n "]) {
    const m = shareMetadata({ ...input, description });
    assert.equal(m.description, "Fallback text");
    assert.equal(m.openGraph.description, "Fallback text");
    assert.equal(m.twitter.description, "Fallback text");
  }
  const m = shareMetadata({ ...input, description: "Floral" });
  assert.equal(m.description, "Floral");
  assert.equal(m.openGraph.description, "Floral");
  assert.equal(m.twitter.description, "Floral");
  assert.equal(shareMetadata({ ...input, description: "", fallback: undefined }).description, "");
});

test("the root 404 titles itself \"page not found\" and isn't indexed (#673)", () => {
  const src = readFileSync(new URL("../app/not-found.tsx", import.meta.url), "utf8");
  assert.match(src, /export async function generateMetadata\(\)/);
  assert.match(src, /errorPageMetadata\(t\(await getLocale\(\), "notFound\.title"\)\)/);
});

test("HarvestYearField never calls taipeiYear() during render (#767)", () => {
  const src = readFileSync(new URL("../components/dashboard/ProvenanceFields.tsx", import.meta.url), "utf8");
  assert.equal(src.split("taipeiYear(").length - 1, 1, "exactly one call");
  assert.match(src, /useSyncExternalStore\(noopSubscribe, lastYear, \(\) => ""\)/);
  assert.doesNotMatch(src, /placeholder=\{String\(taipeiYear/);
});
