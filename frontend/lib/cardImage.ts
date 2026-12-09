/**
 * How a listing card's photo loads, by its position in the list (#742). The first
 * cards are in the first viewport and their photo is the Largest Contentful Paint,
 * so lazy loading only delays it: the first card's photo loads eagerly at high
 * fetch priority, the next three eagerly, the rest lazily.
 */
export type CardImageLoading = "high" | "eager" | "lazy";

/** Cards whose photo loads eagerly: a desktop row on home (4), 1–2 rows elsewhere. */
export const EAGER_CARD_IMAGES = 4;

export function cardImageLoading(index: number): CardImageLoading {
  if (!Number.isInteger(index) || index < 0) return "lazy";
  if (index === 0) return "high";
  return index < EAGER_CARD_IMAGES ? "eager" : "lazy";
}
