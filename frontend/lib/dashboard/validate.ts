// Pure seller-form checks mirroring backend/graph/helpers.go, so sellers see
// mistakes before a round-trip. Only pure sibling imports: `node --test` loads this directly.
// The backend stays the source of truth and re-validates everything.

import { type Coords } from "../taiwan.ts";
import { taipeiYear } from "../taipei.ts";
import { apiLength, hasInvisibleChars } from "../textInput.ts";

export const LIMITS = {
  shopName: 80,
  shopDescription: 2000,
  city: 40,
  coffeeName: 120,
  coffeeDescription: 5000,
  flavorNotes: 10,
  flavorNote: 30,
  variants: 10,
  weightG: 10_000,
  /** An option costs at least NT$1, what a cart accepts (#358, #292 2a). */
  minPriceTwd: 1,
  priceTwd: 1_000_000,
  stock: 100_000,
  provenance: 100,
  altitudeM: 6000,
  harvestYearMin: 2000,
} as const;

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Length as the API counts it: runes of the NFC-composed text. */
export const runes = apiLength;

/**
 * Normalised shop slug, or null when it can't be valid. NFKC first, so a slug
 * typed in a zh-TW IME's full-width mode (ｍｙ－ｓｈｏｐ) becomes my-shop (#936),
 * as the API does.
 */
export function normaliseShopSlug(s: string): string | null {
  const v = s.normalize("NFKC").trim().toLowerCase();
  return v.length >= 3 && v.length <= 48 && SLUG_RE.test(v) ? v : null;
}

/** Suggest a slug from a shop name (ASCII only; Chinese names give ""). */
export function suggestSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
}

/** Split a comma / 、 / newline separated list of flavor notes, deduped case-insensitively. */
export function parseFlavorNotes(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(/[,，、\n]/)) {
    // Composed before de-duplicating, as the API's cleanFlavorNotes does (#1085):
    // "Café" typed precomposed and decomposed is one note there.
    const n = raw.trim().normalize("NFC");
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
  }
  return out;
}

export interface VariantDraft {
  grind: string;
  weightG: string;
  priceTwd: string;
  stock: string;
}

export type VariantProblem = "weight" | "price" | "stock" | "duplicate";

/**
 * Whole-number string within [min, max], else null. TWD has no decimals.
 * Full-width digits and commas are normalised (NFKC); plain digits or
 * correctly grouped thousands ("1,200") are accepted (#464).
 */
export function parseWhole(s: string, min: number, max: number): number | null {
  const t = s.normalize("NFKC").trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(t)) return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

/** Per-row problems for a list of variant rows (index → problem). */
export function variantProblems(rows: VariantDraft[]): Map<number, VariantProblem> {
  const out = new Map<number, VariantProblem>();
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const w = parseWhole(r.weightG, 1, LIMITS.weightG);
    if (w === null) return void out.set(i, "weight");
    if (parseWhole(r.priceTwd, LIMITS.minPriceTwd, LIMITS.priceTwd) === null) return void out.set(i, "price");
    if (parseWhole(r.stock, 0, LIMITS.stock) === null) return void out.set(i, "stock");
    const key = `${r.grind}/${w}`;
    if (seen.has(key)) return void out.set(i, "duplicate");
    seen.add(key);
  });
  return out;
}

// ── Coffee details (shared by the new-coffee and edit-coffee forms) ─────────

/** A coffee's editable text fields. `varietyId` is null when none is set. */
export interface CoffeeDetails {
  name: string;
  description: string;
  originCountryId: string;
  processingMethodId: string;
  varietyId: string | null;
  /** "" = not given (optional since #176). */
  roastLevel: string;
  flavorNotes: string[];
  /** Provenance as typed: blank = not given. Altitudes are metres. */
  producer: string;
  region: string;
  altitudeMin: string;
  altitudeMax: string;
  /** FILTER | ESPRESSO | OMNI, or null when not given. */
  brewMethod: string | null;
  /** The crop year as typed: blank = not given. */
  harvestYear: string;
}

/**
 * "required": name / origin / process (or a text over its limit); "variety",
 * "producer", "region": missing (required since #176); "altitude": missing or
 * invalid; "notesRequired": no flavour note at all (#181); "notes": too many or
 * too long; "harvest": not a valid crop year.
 */
export type CoffeeDetailsProblem =
  | "required" | "variety" | "producer" | "region" | "notesRequired" | "notes" | "altitude" | "harvest";

/**
 * Parse the harvest-year box: blank → null (not given); a whole year from
 * 2000 through `latest` (this year in Taipei) → the year; anything else →
 * "invalid". Mirrors validateHarvestYear in backend/graph/helpers.go.
 */
export function parseHarvestYear(s: string, latest: number = taipeiYear()): number | null | "invalid" {
  const v = s.trim();
  if (!v) return null;
  return parseWhole(v, LIMITS.harvestYearMin, latest) ?? "invalid";
}

export type Altitude = { minM: number | null; maxM: number | null };

/**
 * Parse the altitude boxes (metres; "1,800" and spaces are accepted). Both
 * blank → not given; the lowest alone → one height; a highest without a
 * lowest, a non-whole number, a value outside 0–6000 or a highest below the
 * lowest → "invalid". Mirrors validateAltitude in backend/graph/helpers.go.
 */
export function parseAltitude(min: string, max: string): Altitude | "invalid" {
  const a = min.trim();
  const b = max.trim();
  if (!a) return b ? "invalid" : { minM: null, maxM: null };
  const minM = parseWhole(a, 0, LIMITS.altitudeM);
  if (minM === null) return "invalid";
  if (!b) return { minM, maxM: null };
  const maxM = parseWhole(b, minM, LIMITS.altitudeM);
  return maxM === null ? "invalid" : { minM, maxM };
}

/**
 * First problem with a coffee's details, or null. Mirrors the backend checks
 * (owner's answer on #176): name, origin, process, variety, producer, region,
 * altitude and a flavour note are required; the roast level is optional ("").
 */
export function coffeeDetailsProblem(d: CoffeeDetails, roastLevels: readonly string[]): CoffeeDetailsProblem | null {
  const name = d.name.trim();
  if (!name || !d.originCountryId || !d.processingMethodId) return "required";
  if (d.roastLevel !== "" && !roastLevels.includes(d.roastLevel)) return "required";
  if (runes(name) > LIMITS.coffeeName || runes(d.description.trim()) > LIMITS.coffeeDescription) return "required";
  if (!d.varietyId) return "variety";
  const producer = d.producer.trim();
  const region = d.region.trim();
  if (!producer || runes(producer) > LIMITS.provenance) return "producer";
  if (!region || runes(region) > LIMITS.provenance) return "region";
  const altitude = parseAltitude(d.altitudeMin, d.altitudeMax);
  if (altitude === "invalid" || altitude.minM === null) return "altitude";
  if (d.flavorNotes.length === 0) return "notesRequired";
  if (d.flavorNotes.length > LIMITS.flavorNotes || d.flavorNotes.some((n) => runes(n) > LIMITS.flavorNote)) return "notes";
  if (parseHarvestYear(d.harvestYear) === "invalid") return "harvest";
  return null;
}

/** The fields folded under "More details (optional)" on the coffee forms (#182, #176). */
export type OptionalDetails = Pick<CoffeeDetails, "description" | "brewMethod" | "harvestYear">;

/** How many optional details are filled in, for the "More details" summary. */
export function filledOptionalCount(d: OptionalDetails): number {
  const blank = (s: string | null) => !s || !s.trim();
  return [!blank(d.description), !blank(d.brewMethod), !blank(d.harvestYear)].filter(Boolean).length;
}

/** Problems whose fields live under "More details", so the fold opens to show them. */
export function isOptionalProblem(p: CoffeeDetailsProblem | null): boolean {
  return p === "harvest";
}

/**
 * Which details problem a BAD_USER_INPUT error's `field` points at. `notesSent`
 * is how many flavour notes the request carried: none means the API refused an
 * empty list (#181) rather than too many or too long.
 */
export function apiDetailsProblem(field: string | undefined, notesSent?: number): CoffeeDetailsProblem {
  if (field === "flavorNotes") return notesSent === 0 ? "notesRequired" : "notes";
  // brewMethod / clearBrewMethod / roastLevel can only fail on a stale or tampered form.
  if (field === "varietyId") return "variety";
  if (field === "producer") return "producer";
  if (field === "region") return "region";
  if (field === "altitudeMinM" || field === "altitudeMaxM") return "altitude";
  if (field === "harvestYear" || field === "clearHarvestYear") return "harvest";
  return "required";
}

/** The coffee text fields as sent to createCoffee / updateCoffee (only the ones the API cleans as text). */
export interface CoffeeSentText {
  name?: string;
  description?: string;
  producer?: string;
  region?: string;
  flavorNotes?: readonly string[];
}

/**
 * Whether the API's BAD_USER_INPUT on `field` is explained by control or invisible characters in what was
 * sent (#499): the forms check lengths and required values first, so a filled-in field the API still
 * refuses holds e.g. a zero-width space pasted from a web page, and "required" would be the wrong message.
 */
export function coffeeTextHasBadChars(field: string | undefined, sent: CoffeeSentText): boolean {
  if (field === "flavorNotes") return (sent.flavorNotes ?? []).some(hasInvisibleChars);
  if (field !== "name" && field !== "description" && field !== "producer" && field !== "region") return false;
  const v = sent[field];
  if (typeof v !== "string") return false;
  // The description may hold line breaks (the API keeps "\n" and turns "\r\n" into it).
  return hasInvisibleChars(field === "description" ? v.replace(/\r?\n|\u2028|\u2029/g, " ") : v);
}

/** The `updateCoffee` input for the fields that changed (empty object = nothing to save). */
export interface CoffeeDetailsPatch {
  name?: string;
  description?: string;
  originCountryId?: string;
  processingMethodId?: string;
  varietyId?: string;
  roastLevel?: string;
  clearRoastLevel?: boolean;
  flavorNotes?: string[];
  producer?: string;
  region?: string;
  altitudeMinM?: number;
  altitudeMaxM?: number;
  brewMethod?: string;
  clearBrewMethod?: boolean;
  harvestYear?: number;
  clearHarvestYear?: boolean;
}

export function coffeeDetailsPatch(before: CoffeeDetails, after: CoffeeDetails): CoffeeDetailsPatch {
  const p: CoffeeDetailsPatch = {};
  const name = after.name.trim();
  const description = after.description.trim();
  if (name !== before.name) p.name = name;
  if (description !== before.description) p.description = description;
  if (after.originCountryId !== before.originCountryId) p.originCountryId = after.originCountryId;
  if (after.processingMethodId !== before.processingMethodId) p.processingMethodId = after.processingMethodId;
  if (after.roastLevel !== before.roastLevel) {
    if (after.roastLevel) p.roastLevel = after.roastLevel;
    else p.clearRoastLevel = true;
  }
  // Variety, producer, region and altitude can be changed but not removed
  // (#176): a blank one is left to coffeeDetailsProblem, never sent.
  if (after.varietyId && after.varietyId !== before.varietyId) p.varietyId = after.varietyId;
  // Compared with the stored notes as the box shows them: a note stored with a comma (before #666) reads back as
  // two, and an untouched box must not rewrite it.
  const shown = parseFlavorNotes(before.flavorNotes.join(", "));
  const sameNotes = after.flavorNotes.length === shown.length && after.flavorNotes.every((n, i) => n === shown[i]);
  if (!sameNotes) p.flavorNotes = after.flavorNotes;
  const producer = after.producer.trim();
  const region = after.region.trim();
  if (producer && producer !== before.producer) p.producer = producer;
  if (region && region !== before.region) p.region = region;
  // The API sets both altitude ends together: send the new pair.
  const was = parseAltitude(before.altitudeMin, before.altitudeMax);
  const now = parseAltitude(after.altitudeMin, after.altitudeMax);
  const prev = was === "invalid" ? { minM: null, maxM: null } : was;
  if (now !== "invalid" && now.minM !== null && (now.minM !== prev.minM || now.maxM !== prev.maxM)) {
    p.altitudeMinM = now.minM;
    if (now.maxM !== null) p.altitudeMaxM = now.maxM;
  }
  if ((after.brewMethod || null) !== (before.brewMethod || null)) {
    if (after.brewMethod) p.brewMethod = after.brewMethod;
    else p.clearBrewMethod = true;
  }
  const yearWas = parseHarvestYear(before.harvestYear, Infinity);
  const yearNow = parseHarvestYear(after.harvestYear);
  if (yearNow !== "invalid" && yearNow !== (yearWas === "invalid" ? null : yearWas)) {
    if (yearNow === null) p.clearHarvestYear = true;
    else p.harvestYear = yearNow;
  }
  return p;
}

/**
 * Whether the details form has edits (#1021): anything coffeeDetailsPatch would send, and also edits it can't
 * send, a cleared required field (variety, producer, region, altitude) or a number that doesn't parse ("18o0",
 * "19"), which coffeeDetailsProblem reports on save. Without this the form read as clean: Save looked disabled
 * and leaving dropped the edit with no prompt. A reformatted number ("1,800" for 1800) stays clean.
 */
export function coffeeDetailsDirty(before: CoffeeDetails, after: CoffeeDetails): boolean {
  if (Object.keys(coffeeDetailsPatch(before, after)).length > 0) return true;
  if ((after.varietyId || null) !== (before.varietyId || null)) return true;
  if (after.producer.trim() !== before.producer.trim() || after.region.trim() !== before.region.trim()) return true;
  const now = parseAltitude(after.altitudeMin, after.altitudeMax);
  const was = parseAltitude(before.altitudeMin, before.altitudeMax);
  if (now === "invalid" || was === "invalid") {
    if (now !== was && (after.altitudeMin.trim() !== before.altitudeMin.trim() || after.altitudeMax.trim() !== before.altitudeMax.trim())) return true;
  } else if (now.minM !== was.minM || now.maxM !== was.maxM) {
    return true;
  }
  const yearNow = parseHarvestYear(after.harvestYear);
  return yearNow === "invalid" && after.harvestYear.trim() !== before.harvestYear.trim();
}

// ── Shop profile ─────────────────────────────────────────────────────────────

export { TAIWAN_BOUNDS, inTaiwan, type Coords } from "../taiwan.ts";

/**
 * Parse a lat/lng pair typed by a seller. Both blank → "empty"; a missing half,
 * non-number or out-of-range value → "invalid". Values are rounded to 6
 * decimals (~10 cm), more than enough for a shop pin.
 */
export function parseCoords(lat: string, lng: string): Coords | "empty" | "invalid" {
  // NFKC so full-width digits and "．" from a zh-TW IME read like parseWhole's (#482).
  const a = lat.normalize("NFKC").trim();
  const b = lng.normalize("NFKC").trim();
  if (!a && !b) return "empty";
  if (invalidCoord(a, b)) return "invalid";
  return { lat: roundCoord(Number(a)), lng: roundCoord(Number(b)) };
}

/** Which box parseCoords refused: latitude first when both are bad; null when the pair is fine or both are blank. */
export function invalidCoord(lat: string, lng: string): "lat" | "lng" | null {
  const a = lat.normalize("NFKC").trim();
  const b = lng.normalize("NFKC").trim();
  if (!a && !b) return null;
  const bad = (s: string, max: number) => !/^-?\d+(\.\d+)?$/.test(s) || Math.abs(Number(s)) > max;
  if (bad(a, 90)) return "lat";
  return bad(b, 180) ? "lng" : null;
}

export const roundCoord = (n: number) => Math.round(n * 1e6) / 1e6;

export interface ShopProfile {
  name: string;
  description: string;
  city: string;
  lat: number | null;
  lng: number | null;
}

export type ShopProfileProblem = "required" | "name" | "description" | "city" | "coords";

/** First problem with a shop profile draft, or null. Mirrors updateShop's checks. */
export function shopProfileProblem(p: ShopProfile): ShopProfileProblem | null {
  const name = p.name.trim();
  const city = p.city.trim();
  if (!name || !city) return "required";
  if (runes(name) > LIMITS.shopName) return "name";
  if (runes(p.description.trim()) > LIMITS.shopDescription) return "description";
  if (runes(city) > LIMITS.city) return "city";
  if ((p.lat === null) !== (p.lng === null)) return "coords";
  return null;
}

export interface ShopProfilePatch {
  name?: string;
  description?: string;
  city?: string;
  lat?: number;
  lng?: number;
  clearLocation?: true;
}

/**
 * The `updateShop` input for the fields that changed. A location is always
 * sent as a pair; blanking both halves of a saved location sends
 * `clearLocation` (null alone means "unchanged" to updateShop, #295).
 */
export function shopProfilePatch(before: ShopProfile, after: ShopProfile): ShopProfilePatch {
  const p: ShopProfilePatch = {};
  const name = after.name.trim();
  const description = after.description.trim();
  const city = after.city.trim();
  if (name !== before.name) p.name = name;
  if (description !== before.description) p.description = description;
  if (city !== before.city) p.city = city;
  if (after.lat !== null && after.lng !== null && (after.lat !== before.lat || after.lng !== before.lng)) {
    p.lat = after.lat;
    p.lng = after.lng;
  } else if (after.lat === null && after.lng === null && before.lat !== null) {
    p.clearLocation = true;
  }
  return p;
}

/**
 * Whether the shop profile form has edits (#1097): anything shopProfilePatch would send, and also coordinate
 * boxes that don't parse (only a latitude, "25,033"). Those leave `after` without a point, so on a shop with no
 * saved location the patch is empty: the input was lost on leaving with no prompt.
 */
export function shopProfileDirty(before: ShopProfile, after: ShopProfile, lat: string, lng: string): boolean {
  return parseCoords(lat, lng) === "invalid" || Object.keys(shopProfilePatch(before, after)).length > 0;
}
