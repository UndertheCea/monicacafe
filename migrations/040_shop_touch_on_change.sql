-- 040: shops.updated_at moves only when a column actually changes (#897).
--
-- Migration 036 rebuilt trg_shops_updated_at to skip follower-count changes but,
-- unlike the coffee trigger (028 / 036 / 038), without the
-- OLD.* IS DISTINCT FROM NEW.* guard: updateShop resending the current name, or
-- any other UPDATE that changes nothing, moved Shop.updatedAt and the
-- sitemap's lastmod.
DROP TRIGGER trg_shops_updated_at ON shops;
CREATE TRIGGER trg_shops_updated_at BEFORE UPDATE ON shops FOR EACH ROW
  WHEN (OLD.follower_count = NEW.follower_count AND OLD.* IS DISTINCT FROM NEW.*)
  EXECUTE FUNCTION set_updated_at();
