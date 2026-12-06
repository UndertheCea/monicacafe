-- 032: an index for Coffee.similar's flavour-note candidates (#692).
-- SimilarCoffees scored every public coffee (a seq scan and a flavour-note
-- subplan per row, ~570 ms at 76k coffees). A coffee can only qualify when it
-- shares the origin, the process or a lower-cased flavour note with the source,
-- so the query now prefilters on those three, each backed by an index:
-- idx_coffees_origin_country_id, idx_coffees_processing_method_id (001) and the
-- one below. The score compares notes case-insensitively, so the index has to
-- hold the lower-cased notes; the existing GIN index on raw flavor_notes (002)
-- can't answer `lower(n) = ANY(...)`.
--
-- lower() is only STABLE in Postgres because it depends on the database's
-- ctype. That is fixed when a database is created and never changes under a
-- running one, so declaring the wrapper IMMUTABLE is safe here (restoring into
-- a database with another ctype means a REINDEX). The query must call the same
-- function for the planner to use the index.

CREATE FUNCTION coffee_notes_lower(text[]) RETURNS text[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT ARRAY(SELECT DISTINCT lower(n) FROM unnest($1) AS n) $$;

CREATE INDEX idx_coffees_flavor_notes_lower ON coffees USING GIN (coffee_notes_lower(flavor_notes));
