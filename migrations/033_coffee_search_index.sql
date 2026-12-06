-- 033: a trigram index for the coffee keyword search (#691).
-- Each search word was an OR of ILIKEs over five coffee columns, the flavour
-- notes and four EXISTS lookups, run against every public coffee: ~700 ms per
-- word at 80k coffees. coffee_search_text() puts the coffee's own searchable
-- text into one value, so one ILIKE replaces six and a pg_trgm GIN index can
-- answer it: a selective word now takes ~1 ms, a broad one ~150 ms.
--
-- The fields are joined by U+001F (unit separator). Stored text never holds
-- control characters (the API refuses them), and the store answers a search
-- word containing U+001F with no match, so a pattern can never match across
-- two fields: matching the joined text is the same as matching any one field.
--
-- array_to_string() is only STABLE (it calls the element type's output
-- function); for text[] the result can't change, so declaring the wrapper
-- IMMUTABLE is safe. The query must call the same function for the planner to
-- use the index (store.searchCond).
--
-- pg_trgm ships with Postgres (contrib) and is a trusted extension, so the
-- database owner may create it without being a superuser.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION coffee_search_text(name text, description text, producer text, region text,
    harvest_year integer, flavor_notes text[]) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT concat_ws(E'\x1f', name, description, producer, region, harvest_year::text,
           array_to_string(flavor_notes, E'\x1f')) $$;

CREATE INDEX idx_coffees_search_text ON coffees
  USING GIN (coffee_search_text(name, description, producer, region, harvest_year, flavor_notes) gin_trgm_ops);

-- The shop-name branch of a search word looks shops up first (one per word).
CREATE INDEX idx_shops_name_trgm ON shops USING GIN (name gin_trgm_ops);
