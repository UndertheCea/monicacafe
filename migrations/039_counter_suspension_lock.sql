-- 039: popularity counters can't drift when a save / follow / comment races
-- its author's suspension (#848).
--
-- Migration 036's counter_user_counts() read users.suspended_at with no lock.
-- Suspending (or reinstating) takes FOR NO KEY UPDATE on the users row, while
-- a new saved_coffees / shop_follows / comments row's foreign-key check takes
-- only KEY SHARE, so the two never waited for each other:
--   T1 suspends u; its trigger shifts the counters by -1 for u's rows it sees
--   T2 saves a coffee as u, still sees suspended_at IS NULL, adds +1
--   both commit: u is suspended and the save is counted, for good.
-- Reinstating has the mirror race (one too low), and so do deletes.
--
-- FOR SHARE conflicts with the suspension UPDATE's lock, so the two now run
-- one after the other:
--   * the row write waits for an uncommitted suspension, then reads the
--     committed suspended_at (READ COMMITTED follows the updated row);
--   * a suspension waits for an uncommitted row write, and the shift's queries
--     (plpgsql, volatile) take a fresh snapshot after the wait, so they count it.
-- A missing users row still counts as unsuspended (an account being deleted
-- in this transaction; see 036). Locking needs a VOLATILE function.
CREATE OR REPLACE FUNCTION counter_user_counts(uid UUID) RETURNS boolean AS $$
DECLARE
  suspended TIMESTAMPTZ;
BEGIN
  SELECT suspended_at INTO suspended FROM users WHERE id = uid FOR SHARE;
  RETURN suspended IS NULL;
END;
$$ LANGUAGE plpgsql VOLATILE;
