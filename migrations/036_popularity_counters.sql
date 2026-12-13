-- 036: comment / save / follower counters kept by triggers, for the popular
-- sorts (#811).
--
-- The home page's popular coffees, /coffees sorted by most discussed / most
-- saved and /shops sorted by most followed each aggregated the whole comments,
-- saved_coffees or shop_follows table and then sorted: 81–245 ms at 60k coffees
-- / 200k comments / 300k saves / 100k follows (session-123 audit). With a
-- counter on the row and a partial index in the sort's order, the first page
-- is an index scan (~0.1 ms).
--
-- The counters hold exactly what the reads counted before: rows whose author
-- is not suspended (#327, store.suspendedUserIDs). So they move when
--   * a comment / save / follow is inserted or deleted (by its author not
--     being suspended at that moment);
--   * an account is suspended or unsuspended (all their rows at once);
--   * an account is deleted: its rows go by cascade after the users row is
--     already gone, when the trigger can't see whether it was suspended, so
--     the delete trigger counts the row as unsuspended and a BEFORE DELETE
--     trigger on users first adds a suspended account's rows back.
-- Deleting a coffee or shop deletes its rows by cascade; their counter
-- updates then match nothing.
--
-- The UPDATEs take a FOR NO KEY UPDATE row lock on the coffee or shop, which
-- doesn't conflict with the KEY SHARE locks foreign-key checks take, so a
-- comment or save never waits on an order or another comment's insert, only
-- on a concurrent counter change or seller edit of the same coffee. A counter
-- change is not an edit: updated_at (the sitemap's <lastmod>) stays.

ALTER TABLE coffees
  ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
  ADD COLUMN save_count    INTEGER NOT NULL DEFAULT 0 CHECK (save_count >= 0);
ALTER TABLE shops
  ADD COLUMN follower_count INTEGER NOT NULL DEFAULT 0 CHECK (follower_count >= 0);

-- A counter change leaves updated_at alone (as reordering does, 014 / 028),
-- the backfill below included.
DROP TRIGGER trg_coffees_updated_at ON coffees;
CREATE TRIGGER trg_coffees_updated_at BEFORE UPDATE ON coffees FOR EACH ROW
  WHEN (OLD.shop_position IS NOT DISTINCT FROM NEW.shop_position
    AND OLD.comment_count = NEW.comment_count AND OLD.save_count = NEW.save_count
    AND OLD.* IS DISTINCT FROM NEW.*)
  EXECUTE FUNCTION set_updated_at();
DROP TRIGGER trg_shops_updated_at ON shops;
CREATE TRIGGER trg_shops_updated_at BEFORE UPDATE ON shops FOR EACH ROW
  WHEN (OLD.follower_count = NEW.follower_count)
  EXECUTE FUNCTION set_updated_at();

-- Backfill.
UPDATE coffees c SET comment_count = n FROM (
  SELECT cm.coffee_id, count(*) AS n FROM comments cm JOIN users u ON u.id = cm.user_id
  WHERE u.suspended_at IS NULL GROUP BY cm.coffee_id) x WHERE x.coffee_id = c.id;
UPDATE coffees c SET save_count = n FROM (
  SELECT sv.coffee_id, count(*) AS n FROM saved_coffees sv JOIN users u ON u.id = sv.user_id
  WHERE u.suspended_at IS NULL GROUP BY sv.coffee_id) x WHERE x.coffee_id = c.id;
UPDATE shops s SET follower_count = n FROM (
  SELECT f.shop_id, count(*) AS n FROM shop_follows f JOIN users u ON u.id = f.user_id
  WHERE u.suspended_at IS NULL GROUP BY f.shop_id) x WHERE x.shop_id = s.id;

-- Whether a row's author counts: true unless the users row exists and is
-- suspended (a missing row is an account being deleted; see above).
CREATE FUNCTION counter_user_counts(uid UUID) RETURNS boolean AS $$
  SELECT NOT EXISTS (SELECT 1 FROM users WHERE id = uid AND suspended_at IS NOT NULL)
$$ LANGUAGE sql STABLE;

CREATE FUNCTION count_comment() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF counter_user_counts(NEW.user_id) THEN
      UPDATE coffees SET comment_count = comment_count + 1 WHERE id = NEW.coffee_id;
    END IF;
  ELSIF counter_user_counts(OLD.user_id) THEN
    UPDATE coffees SET comment_count = comment_count - 1 WHERE id = OLD.coffee_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_comments_count AFTER INSERT OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION count_comment();

CREATE FUNCTION count_save() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF counter_user_counts(NEW.user_id) THEN
      UPDATE coffees SET save_count = save_count + 1 WHERE id = NEW.coffee_id;
    END IF;
  ELSIF counter_user_counts(OLD.user_id) THEN
    UPDATE coffees SET save_count = save_count - 1 WHERE id = OLD.coffee_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_saved_coffees_count AFTER INSERT OR DELETE ON saved_coffees
  FOR EACH ROW EXECUTE FUNCTION count_save();

CREATE FUNCTION count_follow() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF counter_user_counts(NEW.user_id) THEN
      UPDATE shops SET follower_count = follower_count + 1 WHERE id = NEW.shop_id;
    END IF;
  ELSIF counter_user_counts(OLD.user_id) THEN
    UPDATE shops SET follower_count = follower_count - 1 WHERE id = OLD.shop_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_shop_follows_count AFTER INSERT OR DELETE ON shop_follows
  FOR EACH ROW EXECUTE FUNCTION count_follow();

-- Moves every counter an account's rows contribute to by delta (+1 / -1).
-- Coffee ids are sorted so two of these can't deadlock on each other.
CREATE FUNCTION shift_user_counters(uid UUID, delta INTEGER) RETURNS void AS $$
BEGIN
  UPDATE coffees c SET comment_count = c.comment_count + delta * x.n FROM (
    SELECT coffee_id, count(*) AS n FROM comments WHERE user_id = uid GROUP BY coffee_id ORDER BY coffee_id) x
  WHERE c.id = x.coffee_id;
  UPDATE coffees c SET save_count = c.save_count + delta * x.n FROM (
    SELECT coffee_id, count(*) AS n FROM saved_coffees WHERE user_id = uid GROUP BY coffee_id ORDER BY coffee_id) x
  WHERE c.id = x.coffee_id;
  UPDATE shops s SET follower_count = s.follower_count + delta * x.n FROM (
    SELECT shop_id, count(*) AS n FROM shop_follows WHERE user_id = uid GROUP BY shop_id ORDER BY shop_id) x
  WHERE s.id = x.shop_id;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION count_user_suspension() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- The cascade's delete triggers will count this account as unsuspended.
    IF OLD.suspended_at IS NOT NULL THEN
      PERFORM shift_user_counters(OLD.id, 1);
    END IF;
    RETURN OLD;
  END IF;
  IF (OLD.suspended_at IS NULL) <> (NEW.suspended_at IS NULL) THEN
    PERFORM shift_user_counters(NEW.id, CASE WHEN NEW.suspended_at IS NULL THEN 1 ELSE -1 END);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_users_suspension_counts AFTER UPDATE OF suspended_at ON users
  FOR EACH ROW EXECUTE FUNCTION count_user_suspension();
CREATE TRIGGER trg_users_delete_counts BEFORE DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION count_user_suspension();

-- The sorts' order, over the rows they can list (publicCoffee also drops
-- suspended shops; there are few, so they are filtered on the way).
CREATE INDEX idx_coffees_popular_comments ON coffees (comment_count DESC, created_at DESC, id)
  WHERE is_published AND archived_at IS NULL;
CREATE INDEX idx_coffees_popular_saves ON coffees (save_count DESC, created_at DESC, id)
  WHERE is_published AND archived_at IS NULL;
CREATE INDEX idx_shops_popular_followers ON shops (follower_count DESC, created_at DESC, id)
  WHERE suspended_at IS NULL;
