-- 035: a partial index for "does this shop have a published coffee?" (#810).
-- /shops, its count, the shop sorts and the /map pins keep only shops with a
-- published coffee (store.hasPublishedCoffee). idx_coffees_shop_id (001) holds
-- drafts too, so the planner hash-aggregated a seq scan of every coffee
-- (or walked another index of every published row): ~24 ms per listing at 60k
-- coffees / 3k shops in the session-123 audit, ~5 ms with an index-only scan here.
-- The predicate matches the query's `c.is_published` exactly, so the planner
-- can prove the index applies.

CREATE INDEX idx_coffees_published_shop_id ON coffees (shop_id) WHERE is_published;
