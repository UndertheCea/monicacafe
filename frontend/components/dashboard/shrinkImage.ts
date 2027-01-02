// Browser-only: scale a photo down before it is uploaded (#212). The rules
// (sizes, formats, which file wins) are pure helpers in lib/dashboard/upload.ts.
import { DERIVATIVE_TYPES, THUMB_QUALITY, MAX_THUMB_BYTES, MAX_MID_BYTES, MID_QUALITY, derivativeOk, midSize, thumbSize } from "@/lib/thumb";
import { stripMetadata } from "@/lib/dashboard/stripMetadata";
import { IMAGE_TYPES, RESIZE_QUALITY, encodeType, needsJpegFallback, needsShrinking, pickUpload, scaledSize } from "@/lib/dashboard/upload";

/** Same name with the new format's extension, so the bucket key reads right. */
function renamed(name: string, type: string): string {
  const ext = type === "image/jpeg" ? "jpg" : type.split("/")[1] || "img";
  const base = name.replace(/\.[^.]*$/, "") || "photo";
  return `${base}.${ext}`;
}

/**
 * A 640 px-wide copy of `file` to store beside the original (#235): WebP, or JPEG
 * where the canvas can't encode WebP (Safari, #725). Null when the browser can't
 * decode it (the page then simply uses the original) or the result is over the
 * API's thumbnail limit.
 */
export async function makeThumbnail(file: File): Promise<Blob | null> {
  return makeDerivative(file, thumbSize, THUMB_QUALITY, MAX_THUMB_BYTES);
}

/**
 * A 1280 px-wide copy of `file` for 2x / 3x phones (#698), WebP or JPEG like the
 * thumbnail, or null when the photo is no wider than that (the original serves),
 * the browser can't decode or encode it, or the result is over the API's limit.
 */
export async function makeMid(file: File): Promise<Blob | null> {
  return makeDerivative(file, midSize, MID_QUALITY, MAX_MID_BYTES);
}

async function makeDerivative(
  file: File,
  size: (w: number, h: number) => { width: number; height: number } | null,
  quality: number,
  maxBytes: number,
): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const target = size(bitmap.width, bitmap.height);
    if (!target) return null;
    const { width, height } = target;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, DERIVATIVE_TYPES[0], quality));
    if (derivativeOk(webp, DERIVATIVE_TYPES[0], maxBytes)) return webp;
    // The canvas gave back something else (Safari returns a PNG): JPEG, on white, since JPEG has no
    // transparency and a transparent logo would otherwise turn black (#725).
    if (webp && webp.type === DERIVATIVE_TYPES[0]) return null; // WebP, just too large: JPEG would be larger still
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, DERIVATIVE_TYPES[1], quality));
    return derivativeOk(jpeg, DERIVATIVE_TYPES[1], maxBytes) ? jpeg : null;
  } finally {
    bitmap.close();
  }
}

/**
 * A smaller copy of `file` when it is larger than MAX_IMAGE_SIDE pixels or
 * MAX_IMAGE_BYTES bytes, else `file` itself. Anything the browser can't decode
 * or encode is returned unchanged; the size check after this decides whether
 * it can still be uploaded. Re-encoding also drops EXIF metadata (camera, GPS
 * position), which a public product photo shouldn't carry anyway.
 */
export async function shrinkImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    // "from-image" applies the EXIF rotation, so phone photos stay upright.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    if (!needsShrinking(file, bitmap.width, bitmap.height)) return file;
    const { width, height, scaled } = scaledSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    const requested = encodeType(file.type);
    let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, requested, RESIZE_QUALITY));
    if (needsJpegFallback(requested, blob)) {
      // Safari can't encode WebP and its PNG is still too big: JPEG, on white rather than black (#726).
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", RESIZE_QUALITY));
    }
    if (!blob) return file;
    const resized = new File([blob], renamed(file.name, blob.type), { type: blob.type, lastModified: file.lastModified });
    return pickUpload(file, resized, { scaled });
  } finally {
    bitmap.close();
  }
}

/** Always re-encode `file` through a canvas (applies orientation, drops all metadata); null when the browser can't. */
async function reencode(file: File): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, encodeType(file.type), RESIZE_QUALITY));
    if (!blob || blob.size <= 0 || !(IMAGE_TYPES as readonly string[]).includes(blob.type)) return null;
    return new File([blob], renamed(file.name, blob.type), { type: blob.type, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}

/**
 * `file` without EXIF / XMP / GPS metadata (#285): its bytes pass through the
 * pure stripper; bytes the stripper can't parse are re-encoded through a
 * canvas instead. Null means neither worked, and the file must not be uploaded.
 */
export async function stripImage(file: File): Promise<File | null> {
  try {
    const clean = stripMetadata(new Uint8Array(await file.arrayBuffer()));
    if (clean) return new File([clean as BlobPart], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    // fall through to the canvas
  }
  return reencode(file);
}

/** Thumbnail bytes through the same stripper (a canvas WebP / JPEG carries none, but nothing is assumed). */
export async function stripThumbnail(blob: Blob | null): Promise<Blob | null> {
  return stripDerived(blob, MAX_THUMB_BYTES);
}

/** Mid-size bytes through the same stripper (#698). */
export async function stripMid(blob: Blob | null): Promise<Blob | null> {
  return stripDerived(blob, MAX_MID_BYTES);
}

async function stripDerived(blob: Blob | null, maxBytes: number): Promise<Blob | null> {
  if (!blob) return null;
  const clean = await stripImage(new File([blob], blob.type === "image/jpeg" ? "thumb.jpg" : "thumb.webp", { type: blob.type }));
  return clean && clean.size <= maxBytes ? clean : null;
}
