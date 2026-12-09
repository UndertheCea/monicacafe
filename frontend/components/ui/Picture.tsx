"use client";

import { useEffect, useRef, useState } from "react";
import { thumbSrcSet, thumbUrl } from "@/lib/thumb";

/**
 * The one image component (#235). Always `decoding="async"` with explicit
 * width/height (so the page doesn't jump), lazy unless `priority` (the first
 * image on a page: eager, high fetch priority).
 *
 * `thumb` shows the 640 px thumbnail stored next to an uploaded original, and
 * falls back to the original when there is none (photos uploaded before #235):
 * a <picture> can't fall back on a 404, so this swaps the src on error. The
 * server-rendered image may fail before React attaches onError, hence the
 * check after mount.
 *
 * `sizes` (#696) is the responsive mode: the browser chooses between the thumbnail
 * and the original by `srcSet` for the given layout width, so a phone doesn't
 * download the 2000 px original as its LCP image. `src` stays the original; if the
 * chosen candidate fails (no thumbnail on an old photo), the srcSet is dropped and
 * the browser reloads `src`. URLs without a thumbnail render as before.
 */
export function Picture({
  src,
  alt,
  width,
  height,
  thumb = false,
  sizes,
  priority = false,
  eager = false,
  className = "h-full w-full object-cover",
}: {
  src: string;
  /** "" for a decorative image whose meaning is written next to it. */
  alt: string;
  width: number;
  height: number;
  thumb?: boolean;
  /** Layout width of the image, e.g. "(min-width: 1024px) 560px, 100vw"; enables the srcSet. */
  sizes?: string;
  priority?: boolean;
  /** Load eagerly at the default fetch priority (an image in the first viewport that isn't the main one, #742). */
  eager?: boolean;
  className?: string;
}) {
  const wanted = (thumb && thumbUrl(src)) || src;
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const srcSet = sizes && !thumb && failedFor !== wanted ? thumbSrcSet(src) : null;
  const shown = failedFor === wanted ? src : wanted;
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0 && (srcSet || wanted !== src)) setFailedFor(wanted);
  }, [wanted, src, srcSet]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={img}
      src={shown}
      srcSet={srcSet ?? undefined}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      width={width}
      height={height}
      loading={priority || eager ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      onError={() => {
        if (srcSet || wanted !== src) setFailedFor(wanted);
      }}
      className={className}
    />
  );
}
