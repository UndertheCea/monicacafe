// The first listing cards' photos load eagerly; the first at high priority (#742).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardImageLoading, EAGER_CARD_IMAGES } from "../lib/cardImage.ts";

test("cardImageLoading by card index", () => {
  for (const [index, want] of [
    [0, "high"],
    [1, "eager"],
    [EAGER_CARD_IMAGES - 1, "eager"],
    [EAGER_CARD_IMAGES, "lazy"],
    [20, "lazy"],
    [-1, "lazy"],
    [1.5, "lazy"],
    [Number.NaN, "lazy"],
  ]) {
    assert.equal(cardImageLoading(index), want, String(index));
  }
});
