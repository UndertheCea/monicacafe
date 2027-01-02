// Where Taiwan is, shared by the seller form's warning and the public map. No imports:
// `node --test` loads this directly.

/** Rough bounding box of Taiwan incl. Penghu, Kinmen, Matsu, Green and Orchid Islands. */
export const TAIWAN_BOUNDS = { minLat: 21.8, maxLat: 26.4, minLng: 118.1, maxLng: 122.1 } as const;

export type Coords = { lat: number; lng: number };

/** Whether a point falls inside Taiwan's rough bounds (a warning, never a block). */
export function inTaiwan({ lat, lng }: Coords): boolean {
  const b = TAIWAN_BOUNDS;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
}

/**
 * The pins the map's first view should fit (#1096): those inside Taiwan, so one shop saved elsewhere doesn't
 * zoom the map out for everyone; all of them when none is inside. It picks the view only, never the markers.
 */
export function boundsPins<T extends Coords>(pins: T[]): T[] {
  const local = pins.filter(inTaiwan);
  return local.length > 0 ? local : pins;
}
