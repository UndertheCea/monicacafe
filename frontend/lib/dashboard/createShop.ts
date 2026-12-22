// What a CONFLICT from createShop means (#392).

import { normaliseShopSlug } from "./validate.ts";

/**
 * Message for a URL name createShop refused as BAD_USER_INPUT (#860): the form checks the format first, so
 * a well-formed one was refused for a platform / staff word ("admin", "official", "monicafe").
 */
export function shopSlugErrorKey(slug: string): "dash.error.slug" | "dash.error.slugReserved" {
  return normaliseShopSlug(slug) ? "dash.error.slugReserved" : "dash.error.slug";
}

/**
 * "hasShop" when the account already owns a shop (e.g. created in another tab: the form should load it),
 * "slugTaken" when the URL name belongs to another shop, null for anything else (not a conflict, or a
 * conflict this form doesn't know, which reads as "couldn't save").
 */
export function createShopConflict(code: string, field?: string): "hasShop" | "slugTaken" | null {
  if (code !== "CONFLICT") return null;
  if (field === "owner") return "hasShop";
  if (field === "slug") return "slugTaken";
  return null;
}
