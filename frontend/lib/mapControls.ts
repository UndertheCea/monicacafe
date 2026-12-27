// Labels for Leaflet's built-in controls (#363), which are English-only by default.
import { t, type Locale, type MessageKey } from "./i18n/core.ts";

export interface MapControlLabels {
  zoomIn: string;
  zoomOut: string;
  closePopup: string;
}

export const MAP_CONTROL_KEYS = {
  zoomIn: "map.zoomIn",
  zoomOut: "map.zoomOut",
  closePopup: "map.closePopup",
} as const satisfies Record<keyof MapControlLabels, MessageKey>;

export function mapControlLabels(locale: Locale): MapControlLabels {
  return {
    zoomIn: t(locale, MAP_CONTROL_KEYS.zoomIn),
    zoomOut: t(locale, MAP_CONTROL_KEYS.zoomOut),
    closePopup: t(locale, MAP_CONTROL_KEYS.closePopup),
  };
}

/**
 * Leaflet options shared by every map (#984): no zoom control of Leaflet's own
 * (each map adds a translated one), no wheel zoom, and on touch screens no
 * one-finger panning, so a swipe over the map scrolls the page (two fingers
 * still move it).
 */
export function mapGestureOptions(mobile: boolean) {
  return { zoomControl: false, scrollWheelZoom: false, dragging: !mobile } as const;
}

/**
 * A map inside a disabled <fieldset> (a seller form locked while signed out,
 * #228) must not take a new point: the browser disables the form controls,
 * not Leaflet's click and drag handlers (#984).
 */
export function insideDisabledFieldset(el: { closest(selector: string): unknown } | null | undefined): boolean {
  return !!el?.closest("fieldset:disabled");
}

/** Pushes Leaflet's top controls below the two-finger hint, which would cover the zoom "+" (#984). */
export const TOUCH_HINT_CLEARANCE = "[&_.leaflet-top]:top-6!"; // important: leaflet.css is unlayered, so it beats a layered utility
