// Focus when the header's search panel closes by itself (#917). Pure, no imports, so `npm test` can load it.

/**
 * Whether focus goes back to the search icon: it is on something in the panel now, or it was and the
 * closing panel dropped it (`lost`: on <body> or a detached node). Focus that is elsewhere stays there.
 */
export function returnToSearchIcon(s: { inPanel: boolean; lost: boolean; hadFocus: boolean }): boolean {
  return s.inPanel || (s.lost && s.hadFocus);
}
