// Image upload helpers (lib/dashboard/upload.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  appendImage,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_SIDE,
  MAX_SOURCE_BYTES,
  encodeType,
  imageFileProblem,
  moveItem,
  needsShrinking,
  percent,
  pickUpload,
  removeAt,
  scaledSize,
  uploadErrorKey,
  uploadDoneKey,
} from "../lib/dashboard/upload.ts";

test("imageFileProblem", () => {
  const cases = [
    [{ type: "image/jpeg", size: 1 }, null],
    [{ type: "image/png", size: MAX_IMAGE_BYTES }, null],
    [{ type: "IMAGE/WEBP", size: 1000 }, null],
    [{ type: "image/png", size: MAX_IMAGE_BYTES + 1 }, "size"],
    [{ type: "image/png", size: 0 }, "size"],
    [{ type: "image/gif", size: 10 }, "type"],
    [{ type: "image/svg+xml", size: 10 }, "type"],
    [{ type: "", size: 10 }, "type"],
  ];
  for (const [file, want] of cases) assert.equal(imageFileProblem(file), want, JSON.stringify(file));
  // A chosen file may be larger, as long as it shrinks before upload (#212).
  assert.equal(imageFileProblem({ type: "image/jpeg", size: 12 * 1024 * 1024 }, MAX_SOURCE_BYTES), null);
  assert.equal(imageFileProblem({ type: "image/jpeg", size: MAX_SOURCE_BYTES + 1 }, MAX_SOURCE_BYTES), "size");
  assert.equal(imageFileProblem({ type: "image/gif", size: 10 }, MAX_SOURCE_BYTES), "type");
});

test("scaledSize", () => {
  const cases = [
    { in: [4032, 3024], want: { width: 2000, height: 1500, scaled: true } },
    { in: [3024, 4032], want: { width: 1500, height: 2000, scaled: true } },
    { in: [MAX_IMAGE_SIDE, 10], want: { width: MAX_IMAGE_SIDE, height: 10, scaled: false } },
    { in: [800, 600], want: { width: 800, height: 600, scaled: false } },
    { in: [6000, 4000], want: { width: 2000, height: 1333, scaled: true } },
    // A panorama keeps at least one pixel of height.
    { in: [100000, 10], want: { width: 2000, height: 1, scaled: true } },
    { in: [0, 0], want: { width: 0, height: 0, scaled: false } },
  ];
  for (const c of cases) assert.deepEqual(scaledSize(...c.in), c.want, c.in.join("x"));
  assert.deepEqual(scaledSize(1000, 500, 100), { width: 100, height: 50, scaled: true });
});

test("needsShrinking", () => {
  assert.equal(needsShrinking({ size: 2_000_000 }, 4032, 3024), true, "too many pixels");
  assert.equal(needsShrinking({ size: MAX_IMAGE_BYTES + 1 }, 1800, 1200), true, "too many bytes");
  assert.equal(needsShrinking({ size: 300_000 }, 1600, 1200), false, "small: uploaded unchanged");
});

test("encodeType", () => {
  assert.equal(encodeType("image/jpeg"), "image/jpeg");
  assert.equal(encodeType("IMAGE/JPEG"), "image/jpeg");
  assert.equal(encodeType("image/png"), "image/webp", "keeps transparency, much smaller");
  assert.equal(encodeType("image/webp"), "image/webp");
});

test("pickUpload", () => {
  const bytesOnly = { scaled: false };
  const original = { type: "image/jpeg", size: 4_000_000, name: "o" };
  const smaller = { type: "image/jpeg", size: 900_000, name: "r" };
  assert.equal(pickUpload(original, smaller, bytesOnly), smaller);
  assert.equal(pickUpload(original, { ...smaller, size: 4_100_000 }, bytesOnly), original, "bigger after re-encoding");
  assert.equal(pickUpload(original, { ...smaller, size: original.size }, bytesOnly), original, "no gain");
  assert.equal(pickUpload(original, { ...smaller, type: "image/bmp" }, bytesOnly), original, "a type the API refuses");
  assert.equal(pickUpload(original, { ...smaller, size: 0 }, bytesOnly), original, "empty output");
  assert.equal(pickUpload(original, null, bytesOnly), original, "couldn't encode");
  // A browser that can't encode WebP returns PNG: allowed, used when smaller.
  const png = { type: "image/png", size: 1_000_000, name: "p" };
  assert.equal(pickUpload({ type: "image/png", size: 8_000_000, name: "o" }, png, bytesOnly), png);
});

test("pickUpload: a photo over the pixel limit is sent scaled even when that file is bigger (#1099)", () => {
  const original = { type: "image/jpeg", size: 600_000, name: "o" };
  const resized = { type: "image/jpeg", size: 900_000, name: "r" };
  const scaled = { scaled: true };
  assert.equal(pickUpload(original, resized, scaled), resized);
  assert.equal(pickUpload(original, { ...resized, size: original.size }, scaled).name, "r", "same size");
  assert.equal(pickUpload(original, { ...resized, size: MAX_IMAGE_BYTES }, scaled).name, "r", "at the upload limit");
  assert.equal(pickUpload(original, { ...resized, size: MAX_IMAGE_BYTES + 1 }, scaled), original, "the API would refuse it");
  assert.equal(pickUpload(original, { ...resized, type: "image/bmp" }, scaled), original, "a type the API refuses");
  assert.equal(pickUpload(original, { ...resized, size: 0 }, scaled), original, "empty output");
  assert.equal(pickUpload(original, null, scaled), original, "couldn't encode");
});

test("percent", () => {
  const cases = [
    [0, 100, 0],
    [50, 100, 50],
    [1, 3, 33],
    [150, 100, 100],
    [10, 0, 0],
    [-5, 10, 0],
  ];
  for (const [loaded, total, want] of cases) assert.equal(percent(loaded, total), want, `${loaded}/${total}`);
});

test("moveItem and removeAt", () => {
  const xs = ["a", "b", "c", "d"];
  assert.deepEqual(moveItem(xs, 0, 1), ["b", "a", "c", "d"]);
  assert.deepEqual(moveItem(xs, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(xs, 1, -1), ["b", "a", "c", "d"]);
  assert.deepEqual(moveItem(xs, 2, 99), ["a", "b", "d", "c"]);
  assert.deepEqual(moveItem(xs, 9, 0), xs);
  assert.deepEqual(xs, ["a", "b", "c", "d"], "input untouched");
  assert.deepEqual(removeAt(xs, 1), ["a", "c", "d"]);
  assert.deepEqual(removeAt(xs, 7), xs);
});

test("uploadErrorKey", () => {
  const cases = [
    ["sign", "UPLOAD_QUOTA", "COFFEE_PHOTO", "img.error.quota"],
    ["sign", "BAD_USER_INPUT", "COFFEE_PHOTO", "img.error.unavailable"],
    ["sign", "INTERNAL_SERVER_ERROR", "COFFEE_PHOTO", "img.error.upload"],
    ["sign", "UNAVAILABLE", "SHOP_LOGO", "img.error.upload"],
    ["save", "BAD_USER_INPUT", "COFFEE_PHOTO", "img.error.save"],
    ["save", "UNAVAILABLE", "SHOP_BANNER", "img.error.save"],
    // Deleted in another tab, or no longer managed: retrying can't work (#877).
    ["sign", "NOT_FOUND", "COFFEE_PHOTO", "cf.notYours"],
    ["sign", "FORBIDDEN", "COFFEE_PHOTO", "cf.notYours"],
    ["save", "NOT_FOUND", "COFFEE_PHOTO", "cf.notYours"],
    ["save", "FORBIDDEN", "COFFEE_PHOTO", "cf.notYours"],
    ["sign", "NOT_FOUND", "SHOP_LOGO", "shop.error.notYours"],
    ["sign", "FORBIDDEN", "SHOP_BANNER", "shop.error.notYours"],
    ["save", "NOT_FOUND", "SHOP_BANNER", "shop.error.notYours"],
    ["save", "FORBIDDEN", "SHOP_LOGO", "shop.error.notYours"],
  ];
  for (const [step, code, kind, want] of cases) assert.equal(uploadErrorKey(step, code, kind), want, `${step}/${code}/${kind}`);
});

test("appendImage adds to the latest list, once, up to the limit", () => {
  assert.deepEqual(appendImage(["a", "b"], "c"), ["a", "b", "c"]);
  assert.deepEqual(appendImage(["a"], "a"), ["a"]);
  assert.deepEqual(appendImage(["a", "b"], "c", 2), ["a", "b"]);
});

test("galleryLocked: a save or a visible uploader's upload locks; a full gallery's stale busy doesn't (#520)", async () => {
  const { galleryLocked, MAX_COFFEE_IMAGES } = await import("../lib/dashboard/upload.ts");
  const cases = [
    // saving, uploading, count, want
    [false, false, 3, false],
    [true, false, 3, true],
    [false, true, 3, true],
    [false, true, MAX_COFFEE_IMAGES - 1, true],
    [false, true, MAX_COFFEE_IMAGES, false],
    [true, true, MAX_COFFEE_IMAGES, true],
  ];
  for (const [saving, uploading, count, want] of cases)
    assert.equal(galleryLocked(saving, uploading, count), want, `${saving}/${uploading}/${count}`);
});

test("needsJpegFallback: only when WebP was asked for, something else came back, and it is still too big (#726)", async () => {
  const { needsJpegFallback, MAX_IMAGE_BYTES } = await import("../lib/dashboard/upload.ts");
  const big = MAX_IMAGE_BYTES + 1;
  assert.equal(needsJpegFallback("image/webp", { type: "image/png", size: big }), true, "Safari's PNG over the limit");
  assert.equal(needsJpegFallback("image/webp", { type: "image/png", size: MAX_IMAGE_BYTES }), false, "a PNG that fits keeps transparency");
  assert.equal(needsJpegFallback("image/webp", { type: "image/webp", size: big }), false, "WebP worked");
  assert.equal(needsJpegFallback("image/jpeg", { type: "image/jpeg", size: big }), false, "JPEG was asked for");
  assert.equal(needsJpegFallback("image/webp", null), false);
});

test("uploadDoneKey names what was saved (#1034)", () => {
  assert.equal(uploadDoneKey("COFFEE_PHOTO"), "img.photoAdded");
  assert.equal(uploadDoneKey("SHOP_LOGO"), "img.logoUpdated");
  assert.equal(uploadDoneKey("SHOP_BANNER"), "img.bannerUpdated");
});

test("a finished upload is announced in a status region that stays mounted, cleared on the next pick (#1034)", () => {
  const read = (f) => readFileSync(new URL(`../components/dashboard/${f}`, import.meta.url), "utf8");
  assert.match(read("ImageUploader.tsx"), /if \(!chosen\) return;\s*onPick\?\.\(\);/);
  for (const [f, set] of [["CoffeeGallery.tsx", "setAnnounced"], ["ShopImages.tsx", "setUploaded"]]) {
    const src = read(f);
    assert.match(src, /<p role="status" className="sr-only">/, f);
    assert.match(src, new RegExp(`onPick=\\{\\(\\) => ${set}\\(null\\)\\}`), f);
    assert.match(src, new RegExp(`await save\\(.*\\);[\\s\\S]*?${set}\\(.*uploadDoneKey\\(`), f);
  }
});
