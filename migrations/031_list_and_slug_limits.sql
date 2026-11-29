-- 031: the remaining Go-only limits in the database too (#587), like 018 (#217)
-- did for names and descriptions. A bug or a second writer can no longer store
-- a 1 MB slug or a 10,000-entry flavour list. The figures match the API:
--   shops.slug            3–48 characters    graph/helpers.go maxSlugLen
--   coffees.flavor_notes  ≤ 10 notes, 1–30   maxFlavorNotes / maxFlavorNoteLen
--   coffees.image_urls    ≤ 8 URLs, ≤ 2048   maxCoffeeImages / cleanImageURL
--   shops.logo_url        ≤ 2048             cleanImageURL
--   shops.banner_url      ≤ 2048
-- char_length counts characters, like the Go checks; the API caps URLs in
-- bytes, which is never fewer than characters, so nothing it accepts fails here.

-- A CHECK can't hold a subquery, so the per-element test is an IMMUTABLE
-- function. It returns true for an empty array.
CREATE FUNCTION text_items_within(items TEXT[], min_len INT, max_len INT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT coalesce(bool_and(i IS NOT NULL AND char_length(i) BETWEEN min_len AND max_len), true)
  FROM unnest(items) AS i
$$;

ALTER TABLE shops
  ADD CONSTRAINT shops_slug_length       CHECK (char_length(slug) BETWEEN 3 AND 48),
  ADD CONSTRAINT shops_logo_url_length   CHECK (char_length(logo_url) <= 2048),
  ADD CONSTRAINT shops_banner_url_length CHECK (char_length(banner_url) <= 2048);

ALTER TABLE coffees
  ADD CONSTRAINT coffees_flavor_notes_limit
    CHECK (cardinality(flavor_notes) <= 10 AND text_items_within(flavor_notes, 1, 30)),
  ADD CONSTRAINT coffees_image_urls_limit
    CHECK (cardinality(image_urls) <= 8 AND text_items_within(image_urls, 1, 2048));
