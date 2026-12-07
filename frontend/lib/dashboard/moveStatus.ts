// The screen-reader announcement after a reorder (#710): sighted sellers see the row jump; this says where it landed.
// Pure, so `npm test` can check the key and numbers.

export type MoveStatus =
  | { key: "dash.movedTo"; vars: { name: string; n: number; total: number } }
  | { key: "img.movedTo"; vars: { n: number; total: number } };

/** A coffee moved from `index` by `delta` places in a lineup of `total`. Positions are 1-based. */
export function coffeeMoveStatus(name: string, index: number, delta: number, total: number): MoveStatus {
  return { key: "dash.movedTo", vars: { name, n: index + delta + 1, total } };
}

/** A photo moved from index `from` to index `to` in a gallery of `total`. */
export function photoMoveStatus(to: number, total: number): MoveStatus {
  return { key: "img.movedTo", vars: { n: to + 1, total } };
}
