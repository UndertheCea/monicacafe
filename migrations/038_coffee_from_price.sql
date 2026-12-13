-- 038: coffees.from_price, the cheapest buyable option, kept by a trigger for
-- the price sorts (#815).
--
-- /coffees sorted by price joined the cheapest buyable option of every
-- matching coffee (store.fromPriceJoin / fromPriceGroupedJoin, #690): ~80–170 ms
-- for the whole catalogue at 270k options. With the price on the row and a
-- partial index in each direction, the first page is an index scan.
--
-- "Buyable" is store.buyableVariant: available, in stock, priced at least
-- NT$1. NULL means nothing is buyable (sold out; last in both directions).
--
-- Every sale changes stock, and migration 026 (#290) made stock-only writes
-- leave the coffee alone, because a sale that row-locked its coffee made all
-- sales of that coffee queue on one lock and let two checkouts deadlock. So:
--   * The trigger is queued only when a write can change the minimum: an
--     option inserted or deleted, one becoming buyable or not (selling out,
--     restocking, availability, archiving), or a buyable option's price.
--     A sale that leaves stock above zero queues nothing and locks nothing.
--   * It is a constraint trigger, DEFERRABLE INITIALLY DEFERRED: it runs at
--     commit, after the transaction has taken every option lock it needs, so
--     a checkout never holds a coffee while waiting for an option.
--     store.ReserveLines takes options in (coffee, option) order, so the
--     deferred events, and with them the coffee locks, come in coffee order
--     in every checkout: two checkouts can't wait on each other's coffees.
--   * It locks the coffee (FOR NO KEY UPDATE, which doesn't conflict with
--     foreign-key checks) and only then reads the minimum, in a statement of
--     its own: under READ COMMITTED that statement sees whatever a concurrent
--     transaction that held the lock committed, so two sales of one coffee
--     can't each write a minimum that misses the other's sell-out.
--   * It writes the row only when the minimum changed. A price change is not
--     an edit to the coffee row: updated_at (the sitemap's <lastmod>) is left
--     to touch_coffee_from_variant (026), which moves it for price and
--     availability changes as before.
-- A transaction that wants to read its own changes' prices (tests) runs
-- SET CONSTRAINTS trg_variants_from_price_write, trg_variants_from_price_change IMMEDIATE.

ALTER TABLE coffees
  ADD COLUMN from_price INTEGER CHECK (from_price >= 1);

DROP TRIGGER trg_coffees_updated_at ON coffees;
CREATE TRIGGER trg_coffees_updated_at BEFORE UPDATE ON coffees FOR EACH ROW
  WHEN (OLD.shop_position IS NOT DISTINCT FROM NEW.shop_position
    AND OLD.comment_count = NEW.comment_count AND OLD.save_count = NEW.save_count
    AND OLD.from_price IS NOT DISTINCT FROM NEW.from_price
    AND OLD.* IS DISTINCT FROM NEW.*)
  EXECUTE FUNCTION set_updated_at();

-- Backfill (updated_at stays: the trigger above skips a from_price change).
UPDATE coffees c SET from_price = m.p FROM (
  SELECT v.coffee_id, min(v.price_twd) AS p FROM variants v
  WHERE v.is_available AND v.stock > 0 AND v.price_twd >= 1 GROUP BY v.coffee_id) m
WHERE m.coffee_id = c.id;

-- Recomputes one coffee's from_price; a coffee that is gone (deleted with its
-- options in this transaction) is skipped.
CREATE FUNCTION refresh_coffee_from_price(cid uuid) RETURNS void AS $$
BEGIN
  PERFORM 1 FROM coffees WHERE id = cid FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  UPDATE coffees c SET from_price = m.p
  FROM (SELECT min(v.price_twd) AS p FROM variants v
        WHERE v.coffee_id = cid AND v.is_available AND v.stock > 0 AND v.price_twd >= 1) m
  WHERE c.id = cid AND c.from_price IS DISTINCT FROM m.p;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION variant_from_price() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM refresh_coffee_from_price(OLD.coffee_id);
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.coffee_id <> OLD.coffee_id) THEN
    PERFORM refresh_coffee_from_price(NEW.coffee_id);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_variants_from_price_write AFTER INSERT OR DELETE ON variants
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION variant_from_price();
CREATE CONSTRAINT TRIGGER trg_variants_from_price_change AFTER UPDATE ON variants
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN ((OLD.is_available AND OLD.stock > 0 AND OLD.price_twd >= 1)
          IS DISTINCT FROM (NEW.is_available AND NEW.stock > 0 AND NEW.price_twd >= 1)
     OR (NEW.is_available AND NEW.stock > 0 AND NEW.price_twd >= 1 AND OLD.price_twd <> NEW.price_twd)
     OR OLD.coffee_id <> NEW.coffee_id)
  EXECUTE FUNCTION variant_from_price();

-- The price sorts' order over the rows they can list (publicCoffee also
-- drops suspended shops; there are few, so they are filtered on the way).
CREATE INDEX idx_coffees_from_price_asc ON coffees (from_price ASC NULLS LAST, created_at DESC, id)
  WHERE is_published AND archived_at IS NULL;
CREATE INDEX idx_coffees_from_price_desc ON coffees (from_price DESC NULLS LAST, created_at DESC, id)
  WHERE is_published AND archived_at IS NULL;
