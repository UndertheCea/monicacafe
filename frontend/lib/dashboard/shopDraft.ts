// The shop profile editor's boxes against the stored shop (#947). Pure; run with `npm test`.
import type { ShopProfile } from "./validate.ts";

export interface ShopBoxes {
  name: string;
  description: string;
  city: string;
  lat: string;
  lng: string;
}

/** What the boxes show for a stored shop. */
export function shopBoxes(s: ShopProfile): ShopBoxes {
  return {
    name: s.name,
    description: s.description,
    city: s.city,
    lat: s.lat === null ? "" : String(s.lat),
    lng: s.lng === null ? "" : String(s.lng),
  };
}

// Untouched = the box would save nothing: text is compared trimmed (as shopProfilePatch does), a coordinate by number.
const sameText = (box: string, stored: string) => box === stored || box.trim() === stored;
const sameCoord = (box: string, stored: number | null) => {
  const s = box.normalize("NFKC").trim();
  return stored === null ? s === "" : s !== "" && Number(s) === stored;
};

/**
 * The boxes after the stored shop changed under them (a reload brought another device's edit): untouched boxes take
 * the new value, edited ones keep the seller's text. Latitude and longitude move as a pair, so a point is never made
 * of one old and one new half.
 */
export function followShop(boxes: ShopBoxes, prev: ShopProfile, next: ShopProfile): ShopBoxes {
  const shown = shopBoxes(next);
  const pointUntouched = sameCoord(boxes.lat, prev.lat) && sameCoord(boxes.lng, prev.lng);
  return {
    name: sameText(boxes.name, prev.name) ? shown.name : boxes.name,
    description: sameText(boxes.description, prev.description) ? shown.description : boxes.description,
    city: sameText(boxes.city, prev.city) ? shown.city : boxes.city,
    lat: pointUntouched ? shown.lat : boxes.lat,
    lng: pointUntouched ? shown.lng : boxes.lng,
  };
}
