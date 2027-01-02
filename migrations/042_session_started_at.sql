-- 042: when a session began, kept across refresh rotation (#1094).
--
-- Refresh rotation (RotateRefreshToken) inserts a new refresh_tokens row on
-- every refresh, so created_at is the last refresh, not the sign-in, and
-- walking replaced_by back is unreliable once expired predecessors are pruned.
-- session_started_at is set when a session starts (login, register, password
-- change) and copied to each successor. Rows from before this migration only
-- know their own created_at, the best start time there is for them.
ALTER TABLE refresh_tokens ADD COLUMN session_started_at TIMESTAMPTZ;
UPDATE refresh_tokens SET session_started_at = created_at;
ALTER TABLE refresh_tokens
  ALTER COLUMN session_started_at SET DEFAULT now(),
  ALTER COLUMN session_started_at SET NOT NULL;
