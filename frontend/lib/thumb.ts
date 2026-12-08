// Pure helpers for image thumbnails (#235). No imports: `node --test` loads this directly.
// The browser uploads a 640 px WebP beside each original; its key is derived from
// the original's (backend/internal/storage ThumbKey), and only the original's URL
// is ever saved.

/** Width, in pixels, of the thumbnail stored beside every uploaded photo. */
export const THUMB_WIDTH = 640;
/** Quality of the thumbnail's WebP encoding. */
export const THUMB_QUALITY = 0.8;
/** Largest thumbnail the API accepts (backend storage.MaxThumbBytes). */
export const MAX_THUMB_BYTES = 512 * 1024;

/**
 * Pixel size of the thumbnail of a width x height image: THUMB_WIDTH wide,
 * keeping the aspect ratio, and never larger than the image itself.
 */
export function thumbSize(width: number, height: number): { width: number; height: number } {
  if (!(width > 0 && height > 0)) return { width, height };
  if (width <= THUMB_WIDTH) return { width, height };
  return { width: THUMB_WIDTH, height: Math.max(1, Math.round((height * THUMB_WIDTH) / width)) };
}

/** Width, in pixels, of the mid-size WebP stored beside photos wider than it (#698). */
export const MID_WIDTH = 1280;
/** Quality of the mid-size's WebP encoding. */
export const MID_QUALITY = 0.8;
/** Largest mid-size the API accepts (backend storage.MaxMidBytes). */
export const MAX_MID_BYTES = 1024 * 1024;

/**
 * Pixel size of the mid-size of a width x height image, or null when the image
 * is no wider than MID_WIDTH (the original already serves 2x / 3x phones, so no
 * mid-size is made and the key carries no marker).
 */
export function midSize(width: number, height: number): { width: number; height: number } | null {
  if (!(width > MID_WIDTH && height > 0)) return null;
  return { width: MID_WIDTH, height: Math.max(1, Math.round((height * MID_WIDTH) / width)) };
}

// The shape backend/internal/storage creates: <shops|coffees>/<uuid>/<kind>-<24 hex>[m].<ext>
// The "m" before the extension is the backend's MidMarker: the upload that
// issued this key also stored a ".mid.webp" (#698). Older photos lack it.
const ORIGINAL = /^(https?:\/\/[^?#]*\/(?:shops|coffees)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z]+-[0-9a-f]{24}(m?))\.(?:jpg|png|webp)$/;

/**
 * URL of the thumbnail stored next to an uploaded original
 * ("…/photo-<hex>.jpg" becomes "…/photo-<hex>.thumb.webp"), or null for any
 * other URL (a thumbnail itself, another host's image, an old-style key).
 * Photos uploaded before #235 have no thumbnail: callers fall back to the original on a 404.
 */
export function thumbUrl(original: string | null | undefined): string | null {
  const m = original ? ORIGINAL.exec(original) : null;
  return m ? `${m[1]}.thumb.webp` : null;
}

/**
 * URL of the ~1280 px derivative stored next to an original, or null when there
 * is none: not our URL, or a photo uploaded without one. Only the original's URL
 * is saved, so whether a mid-size exists must be readable from it alone: the
 * backend ends the random part of the key with "m" exactly when the upload
 * stored a mid-size (storage.NewMidKey / MidKey), so an old photo never gets a
 * 1280w candidate that would 404.
 */
export function midUrl(original: string | null | undefined): string | null {
  const m = original ? ORIGINAL.exec(original) : null;
  return m && m[2] ? `${m[1]}.mid.webp` : null;
}

/** Width, in pixels, the browser is told the original is (uploads are resized to at most this, #235). */
export const ORIGINAL_WIDTH = 2000;

/**
 * `srcset` for an uploaded original: its thumbnail at THUMB_WIDTH, its mid-size
 * at MID_WIDTH (only when the key says one exists, #698) and the original at
 * ORIGINAL_WIDTH, so a 1x phone picks the thumbnail, a 2x / 3x phone the mid-size
 * and a wide screen the original (pair it with a `sizes` string). Null when the
 * URL has no thumbnail (not ours).
 */
export function thumbSrcSet(original: string | null | undefined): string | null {
  const thumb = thumbUrl(original);
  if (!thumb || !original) return null;
  const mid = midUrl(original);
  return [`${thumb} ${THUMB_WIDTH}w`, ...(mid ? [`${mid} ${MID_WIDTH}w`] : []), `${original} ${ORIGINAL_WIDTH}w`].join(", ");
}

/**
 * The types a thumbnail / mid-size may be encoded as, in order of preference. Safari's canvas can't encode WebP
 * (it hands back a PNG), so its derivatives are JPEG (#725); the API signs both PUTs with the type the upload names
 * (`derivativeContentType`) and the keys keep their ".webp" names.
 */
export const DERIVATIVE_TYPES = ["image/webp", "image/jpeg"] as const;
export type DerivativeType = (typeof DERIVATIVE_TYPES)[number];

/** Whether a canvas's `toBlob(…, requested)` result can be stored as a derivative under `maxBytes`. */
export function derivativeOk(blob: { type: string; size: number } | null, requested: DerivativeType, maxBytes: number): boolean {
  return !!blob && blob.type === requested && blob.size > 0 && blob.size <= maxBytes;
}

/**
 * The derivatives to upload and the fields to add to `createImageUpload`'s input. Both derivatives are signed with
 * one type, so a mid-size whose type differs from the thumbnail's is left out (the original serves instead).
 * `derivativeContentType` is sent only for JPEG, so WebP uploads ask exactly what they always did.
 */
export function derivativeUpload<B extends { type: string; size: number }>(
  thumb: B | null,
  mid: B | null,
): { thumb: B | null; mid: B | null; input: { thumbnailByteSize?: number; midByteSize?: number; derivativeContentType?: string } } {
  const keepMid = mid && (!thumb || mid.type === thumb.type) ? mid : null;
  const type = (thumb ?? keepMid)?.type;
  return {
    thumb,
    mid: keepMid,
    input: {
      ...(thumb ? { thumbnailByteSize: thumb.size } : {}),
      ...(keepMid ? { midByteSize: keepMid.size } : {}),
      ...(type && type !== DERIVATIVE_TYPES[0] ? { derivativeContentType: type } : {}),
    },
  };
}
