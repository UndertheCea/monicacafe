// Pure decisions for the cart UI (#372, #374). Kept apart from lib/cart.ts.

/**
 * What the coffee page's cart button is. Without JavaScript the auth state
 * never leaves "loading", so loading shows the sign-in link too (#372); once
 * the session resolves, signed-in visitors get the real "Add to cart" button.
 */
export function addToCartMode(status: "loading" | "anonymous" | "authenticated"): "login" | "add" {
  return status === "authenticated" ? "add" : "login";
}

/**
 * The draft that still counts: one the picker offers. A cart reload can shrink
 * a line's choices (stock fell) while an unsaved pick is kept, and a `<select>`
 * whose value has no option shows some other number (#435).
 */
function liveDraft(draft: number | undefined, choices?: readonly number[]): number | undefined {
  if (draft === undefined || (choices && !choices.includes(draft))) return undefined;
  return draft;
}

/** The quantity chosen in a cart line's picker: the unsaved choice if still offered, else the saved one. */
export function chosenQuantity(saved: number, draft: number | undefined, choices?: readonly number[]): number {
  return liveDraft(draft, choices) ?? saved;
}

/** Whether "Update" has anything to save (#374): the chosen quantity differs from the saved one. */
export function quantityChanged(saved: number, draft: number | undefined, choices?: readonly number[]): boolean {
  const d = liveDraft(draft, choices);
  return d !== undefined && d !== saved;
}

/**
 * Where focus goes after a line is removed (#374): the line that followed it,
 * else the one before it, else the cart heading. `ids` are the line ids in
 * the order shown, before the removal.
 */
export function focusTargetAfterRemove(
  ids: string[],
  removedId: string,
): { kind: "line"; id: string } | { kind: "heading" } {
  const i = ids.indexOf(removedId);
  const rest = ids.filter((id) => id !== removedId);
  if (rest.length === 0) return { kind: "heading" };
  return { kind: "line", id: rest[Math.min(i < 0 ? 0 : i, rest.length - 1)] };
}

/**
 * Where focus goes when a refused write made the page reload and the line is
 * gone (#635): the usual remove target. Null when the line is still listed
 * (its own controls keep focus).
 */
export function focusAfterReload(
  before: string[],
  lineId: string,
  after: string[],
): ReturnType<typeof focusTargetAfterRemove> | null {
  return after.includes(lineId) ? null : focusTargetAfterRemove(before, lineId);
}

/**
 * The text of the cart page's always-mounted status line (#635): the saved
 * total after a change, or that the cart is now empty once the last line is gone.
 */
export function cartStatus(
  itemCount: number,
  savedTotal: number | null,
): { key: "cart.nowEmpty" } | { key: "cart.saved"; total: number } | null {
  if (savedTotal === null) return null;
  return itemCount === 0 ? { key: "cart.nowEmpty" } : { key: "cart.saved", total: savedTotal };
}

/**
 * The add-to-cart answer to show: only under the option it was sent for. The
 * option can be changed while an add is in flight (#959).
 */
export function noteFor<T extends { variantId: string }>(note: T | null, chosenId: string): T | null {
  return note?.variantId === chosenId ? note : null;
}

/**
 * The line problem to keep after the buyer picks a new quantity on `lineId`:
 * that line's error goes (the pick is the correction), another line's stays
 * (#1007).
 */
export function problemAfterPick<T extends { line: string }>(problem: T | null, lineId: string): T | null {
  return problem?.line === lineId ? null : problem;
}
