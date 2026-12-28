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

/** What the open-a-shop form holds; the URL name counts too, it may have been typed by hand. */
export interface CreateShopFields {
  name: string;
  city: string;
  slug: string;
  description: string;
}

/**
 * Whether leaving the open-a-shop form would lose typed work (#987): any field holding more than white
 * space. The URL name filled in from the shop name only counts with it, so it adds nothing on its own.
 */
export function createShopDirty(f: CreateShopFields): boolean {
  return [f.name, f.city, f.slug, f.description].some((v) => v.trim() !== "");
}

/**
 * The fields whose errors a shop-name edit clears (#1000): the name, and the URL name too while it still follows
 * the name (not typed by hand), because the edit gives it a new value and an old "taken" error would sit on it.
 */
export function clearedByNameChange(slugTouched: boolean): ("name" | "slug")[] {
  return slugTouched ? ["name"] : ["name", "slug"];
}
