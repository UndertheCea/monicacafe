// Safari can't encode WebP on a canvas, so its thumbnails / mid-sizes are JPEG (#725). Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DERIVATIVE_TYPES, derivativeOk, derivativeUpload } from "../lib/thumb.ts";

const webp = (size) => ({ type: "image/webp", size });
const jpeg = (size) => ({ type: "image/jpeg", size });

test("derivativeOk: only the requested type, non-empty and within the limit", () => {
  assert.deepEqual([...DERIVATIVE_TYPES], ["image/webp", "image/jpeg"]);
  assert.equal(derivativeOk(webp(10), "image/webp", 100), true);
  assert.equal(derivativeOk(jpeg(100), "image/jpeg", 100), true);
  assert.equal(derivativeOk({ type: "image/png", size: 10 }, "image/webp", 100), false, "Safari's PNG stand-in");
  assert.equal(derivativeOk(webp(101), "image/webp", 100), false);
  assert.equal(derivativeOk(webp(0), "image/webp", 100), false);
  assert.equal(derivativeOk(null, "image/webp", 100), false);
});

test("derivativeUpload: WebP uploads ask exactly what they always did", () => {
  const t = webp(10), m = webp(20);
  assert.deepEqual(derivativeUpload(t, m), { thumb: t, mid: m, input: { thumbnailByteSize: 10, midByteSize: 20 } });
  assert.deepEqual(derivativeUpload(t, null), { thumb: t, mid: null, input: { thumbnailByteSize: 10 } });
  assert.deepEqual(derivativeUpload(null, null), { thumb: null, mid: null, input: {} });
});

test("derivativeUpload: JPEG derivatives name their type", () => {
  const t = jpeg(10), m = jpeg(20);
  assert.deepEqual(derivativeUpload(t, m), {
    thumb: t,
    mid: m,
    input: { thumbnailByteSize: 10, midByteSize: 20, derivativeContentType: "image/jpeg" },
  });
  assert.deepEqual(derivativeUpload(null, m).input, { midByteSize: 20, derivativeContentType: "image/jpeg" });
});

test("derivativeUpload: one type for both, so a mismatched mid-size is left out", () => {
  const t = webp(10), m = jpeg(20);
  assert.deepEqual(derivativeUpload(t, m), { thumb: t, mid: null, input: { thumbnailByteSize: 10 } });
});

test("the uploader sends derivativeUpload's fields and the encoder falls back to JPEG on white", () => {
  const uploader = readFileSync(new URL("../components/dashboard/ImageUploader.tsx", import.meta.url), "utf8");
  assert.match(uploader, /derivativeUpload\(/);
  assert.match(uploader, /byteSize: file\.size, \.\.\.derived \}/);
  const shrink = readFileSync(new URL("../components/dashboard/shrinkImage.ts", import.meta.url), "utf8");
  assert.match(shrink, /DERIVATIVE_TYPES\[1\]/);
  assert.match(shrink, /destination-over[\s\S]*#ffffff[\s\S]*DERIVATIVE_TYPES\[1\]/);
});
