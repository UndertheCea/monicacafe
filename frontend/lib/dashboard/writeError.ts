// One message for the refusals every seller write can meet (#339).
import type { MessageKey } from "../i18n/dict";
import { rateLimitMessage } from "../errors.ts";
import { moderationBlockKey } from "./takedown.ts";

export type DashWriteError = { key: MessageKey; vars?: Record<string, number> };

/**
 * Message for a seller write refused because the shop is suspended
 * (SHOP_SUSPENDED), the coffee was taken down (TAKEN_DOWN) or the seller
 * saved too often (RATE_LIMITED, with the wait). null for any other code, so
 * each form keeps its own message.
 */
export function dashWriteError(code: string, retryAfter?: number): DashWriteError | null {
  const blocked = moderationBlockKey(code);
  if (blocked) return { key: blocked };
  if (code === "RATE_LIMITED") return rateLimitMessage(retryAfter);
  return null;
}

/** The publish / unpublish toggle on a dashboard row (#489). */
export function publishToggleError(code: string, retryAfter: number | undefined, publish: boolean): DashWriteError {
  return (
    dashWriteError(code, retryAfter) ?? {
      key:
        code === "BAD_USER_INPUT" && publish
          ? "dash.error.publishNeedsVariant"
          : code === "NOT_FOUND" || code === "FORBIDDEN"
            ? "cf.notYours" // deleted in another tab: "try again" can't help (#869)
            : "dash.error.generic",
    }
  );
}

/**
 * The coffee details form when the request was refused as a whole (not a field): NOT_FOUND (deleted in another
 * tab) reads like FORBIDDEN, as deleteCoffee and duplicateCoffee already do, since "try again" can't help (#706).
 */
export function coffeeSaveErrorKey(code: string): "cf.notYours" | "cf.error.generic" {
  return code === "FORBIDDEN" || code === "NOT_FOUND" ? "cf.notYours" : "cf.error.generic";
}

/**
 * Saving the shop's order with ↑ / ↓ (#489). BAD_USER_INPUT on `coffeeIds` means the shop's coffees changed
 * elsewhere (#883): "try again" can't help with the old list, so the dashboard reloads it and says so.
 */
export function reorderError(code: string, retryAfter?: number, field?: string): DashWriteError {
  return (
    dashWriteError(code, retryAfter) ?? {
      key: code === "BAD_USER_INPUT" && field === "coffeeIds" ? "dash.error.reorderStale" : "dash.error.reorder",
    }
  );
}

/**
 * Moving or removing a coffee's photo (#869): nothing was uploaded, so not img.error.save; a coffee deleted in another
 * tab reads like the other coffee writes.
 */
export function photoChangeError(code: string, retryAfter?: number, field?: string): DashWriteError {
  if (isGalleryConflict(code, field)) return { key: "img.error.changedElsewhere" };
  return dashWriteError(code, retryAfter) ?? { key: code === "NOT_FOUND" || code === "FORBIDDEN" ? "cf.notYours" : "img.error.change" };
}

/**
 * The gallery changed in another tab or device since this one loaded it (#1098): updateCoffee's
 * expectedImageUrls no longer matched, nothing was saved. The gallery reloads its list.
 */
export function isGalleryConflict(code: string, field?: string): boolean {
  return code === "CONFLICT" && field === "imageUrls";
}
