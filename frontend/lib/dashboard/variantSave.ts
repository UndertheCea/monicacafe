// Pure helpers for saving one option row on the dashboard (updateVariant).
import type { MessageKey } from "../i18n/dict";
import { mergeSavedDraft } from "./draftMerge.ts";
import { parseWhole, type VariantDraft } from "./validate.ts";

export interface VariantUpdateInput {
  priceTwd?: number;
  stock?: number;
  /** The stock the seller last loaded; the API refuses with STOCK_CHANGED if an order changed it (#277). */
  expectedStock?: number;
  isAvailable?: boolean;
}

/**
 * The updateVariant input for a row, or null when nothing changed. The price is
 * sent only when it differs from the stored one, so an option stored at NT$0
 * before #358 can still be switched off or restocked (#481). Stock is sent only
 * when the seller changed it, and then always with the stock they last saw, so
 * a save can't silently overwrite bags an order took meanwhile. isAvailable
 * (the on-sale switch) is sent only when toggled.
 */
export function variantUpdateInput(
  loaded: { priceTwd?: number; stock: number },
  next: { priceTwd: number; stock: number },
  availability?: boolean,
): VariantUpdateInput | null {
  const input: VariantUpdateInput = {};
  if (next.priceTwd !== loaded.priceTwd) input.priceTwd = next.priceTwd;
  if (next.stock !== loaded.stock) {
    input.stock = next.stock;
    input.expectedStock = loaded.stock;
  }
  if (availability !== undefined) input.isAvailable = availability;
  return Object.keys(input).length > 0 ? input : null;
}

/**
 * Whether a typed field still holds the stored value: it parses to it, or its
 * text is exactly it even when that no longer passes today's limits (an NT$0
 * option stored before #358, #434).
 */
export function sameAsStored(parsed: number | null, text: string | undefined, value: number): boolean {
  return parsed === value ||
    (text !== undefined && (text.trim() === String(value) || parseWhole(text, 0, Number.MAX_SAFE_INTEGER) === value));
}

/**
 * The price a row saves with: the stored one when the box still holds it (even
 * NT$0, #481), otherwise the parsed value (null = show the price error).
 */
export function rowPrice(stored: number, parsed: number | null, text: string): number | null {
  return sameAsStored(parsed, text, stored) ? stored : parsed;
}

/**
 * Whether a row differs from what is stored. The checkbox is compared with the
 * stored switch (`onSale`), never with `isAvailable`, which is also false when
 * the stock is 0, so a sold-out row saved "off sale" isn't left dirty (#318).
 * A field whose typed text is exactly the stored value is unchanged even when
 * it no longer parses within today's limits: an untouched NT$0 option stored
 * before #358 must not open as "unsaved changes" (#434).
 */
export function variantRowDirty(
  stored: { priceTwd: number; stock: number; onSale: boolean },
  row: { priceTwd: number | null; stock: number | null; onSale: boolean; priceText?: string; stockText?: string },
): boolean {
  return !sameAsStored(row.priceTwd, row.priceText, stored.priceTwd) ||
    !sameAsStored(row.stock, row.stockText, stored.stock) ||
    row.onSale !== stored.onSale;
}

/**
 * Message for a failed option save or add, by API error code. NOT_FOUND means
 * the option was deleted in another tab and FORBIDDEN that the coffee is no
 * longer the seller's: "try again" can't help either (#801).
 */
export function variantSaveErrorKey(code: string): MessageKey {
  if (code === "STOCK_CHANGED") return "cf.error.stockChanged";
  if (code === "CONFLICT") return "cf.error.duplicate";
  if (code === "NOT_FOUND") return "cf.error.variantGone";
  if (code === "FORBIDDEN") return "cf.notYours";
  return "cf.error.generic";
}

/** Whether a refused option write should reload the coffee: what is stored changed under the editor (#801). */
export function variantErrorReloads(code: string): boolean {
  return code === "STOCK_CHANGED" || code === "NOT_FOUND" || code === "FORBIDDEN";
}

export type VariantBox = "price" | "stock" | "weight";

const VARIANT_BOX: Record<string, { box: VariantBox; key: MessageKey }> = {
  priceTwd: { box: "price", key: "cf.error.price" },
  stock: { box: "stock", key: "cf.error.stock" },
  weightG: { box: "weight", key: "cf.error.weight" },
};

/**
 * The box (and its range message) a BAD_USER_INPUT from addVariant /
 * updateVariant belongs under, from the API's `field` (#801). null for any
 * other refusal, which stays a form-level message.
 */
export function variantFieldError(code: string, field: string | undefined): { box: VariantBox; key: MessageKey } | null {
  if (code !== "BAD_USER_INPUT" || field === undefined) return null;
  return Object.hasOwn(VARIANT_BOX, field) ? VARIANT_BOX[field] : null;
}

/**
 * What an option row's text box shows after the stored value changed under it
 * (a reload after adding / deleting an option or STOCK_CHANGED, #616): the new
 * stored value while the box still holds the previous one, otherwise what the
 * seller typed. A row kept its mount-time text before, so an untouched row
 * turned dirty and saved the old stock against the new expectedStock, undoing
 * bags an order took.
 */
export function followStored(text: string, prevStored: number, nextStored: number): string {
  if (prevStored === nextStored) return text;
  return sameAsStored(parseWhole(text, 0, Number.MAX_SAFE_INTEGER), text, prevStored) ? String(nextStored) : text;
}

/**
 * Message for a failed "add option": the 11th option (another tab added one) is
 * LIMIT_REACHED and says so (#801); NOT_FOUND here means the coffee itself is gone.
 */
export function addVariantErrorKey(code: string): MessageKey {
  if (code === "LIMIT_REACHED") return "cf.error.tooManyVariants";
  if (code === "NOT_FOUND") return "cf.notYours";
  return variantSaveErrorKey(code);
}

/**
 * The "Add option" row after an add succeeds (#870): the boxes still holding what was sent empty out (the grind stays,
 * ready for the next size); a box the seller changed while the request was in flight keeps the newer value.
 */
export function addedRowReset(current: VariantDraft, sent: VariantDraft): VariantDraft {
  return mergeSavedDraft(current, sent, { grind: sent.grind, weightG: "", priceTwd: "", stock: "0" });
}
