-- 037: indexes for Coffee.similar's capped candidate groups (#812).
-- SimilarCoffees scores only the newest public coffees (from other shops) that
-- share the source's origin, the newest that share its process and the newest
-- that share a flavour note, at most store.similarCandidates of each. These
-- give the first two groups in that order, so each stops after the cap instead
-- of reading every coffee of a broad origin or process: at 60k coffees the
-- page's similar list went from ~220 ms to ~15 ms. (The note group reads the
-- GIN index of migration 032 and sorts what it finds.) The predicate matches
-- the query's `c.is_published AND c.archived_at IS NULL`.

CREATE INDEX idx_coffees_public_origin_created ON coffees (origin_country_id, created_at DESC)
  WHERE is_published AND archived_at IS NULL;
CREATE INDEX idx_coffees_public_process_created ON coffees (processing_method_id, created_at DESC)
  WHERE is_published AND archived_at IS NULL;
