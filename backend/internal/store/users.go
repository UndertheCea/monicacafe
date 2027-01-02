package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/underthecea/monicacafe/backend/internal/auth"
)

const userColumns = `id, email, password_hash, display_name, role, created_at, suspended_at, token_version`

func scanUser(row interface{ Scan(...any) error }) (*User, error) {
	var u User
	if err := row.Scan(&u.ID, &u.Email, &u.PasswordHash, &u.DisplayName, &u.Role, &u.CreatedAt,
		&u.SuspendedAt, &u.TokenVersion); err != nil {
		return nil, mapErr(err)
	}
	return &u, nil
}

// CreateUser inserts a new BUYER account. Returns ErrConflict if the email is taken.
func (s *Store) CreateUser(ctx context.Context, email, passwordHash, displayName string) (*User, error) {
	return scanUser(s.db.QueryRow(ctx, `
		INSERT INTO users (email, password_hash, display_name)
		VALUES ($1, $2, $3)
		RETURNING `+userColumns, email, passwordHash, displayName))
}

// UserByID fetches a user by primary key.
func (s *Store) UserByID(ctx context.Context, id string) (*User, error) {
	return scanUser(s.db.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE id = $1`, id))
}

// UserByEmail fetches a user by (case-insensitive) email.
func (s *Store) UserByEmail(ctx context.Context, email string) (*User, error) {
	return scanUser(s.db.QueryRow(ctx, `SELECT `+userColumns+` FROM users WHERE email = $1`, email))
}

// UsersByIDs batch-fetches users, keyed by ID. Missing IDs are omitted.
func (s *Store) UsersByIDs(ctx context.Context, ids []string) (map[string]*User, error) {
	rows, err := s.db.Query(ctx, `SELECT `+userColumns+` FROM users WHERE id = ANY($1::uuid[])`, ids)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	out := make(map[string]*User, len(ids))
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out[u.ID] = u
	}
	return out, mapErr(rows.Err())
}

// UpdateDisplayName sets a user's display name and returns the updated row.
func (s *Store) UpdateDisplayName(ctx context.Context, userID, displayName string) (*User, error) {
	return scanUser(s.db.QueryRow(ctx, `
		UPDATE users SET display_name = $2 WHERE id = $1 RETURNING `+userColumns, userID, displayName))
}

// ChangePassword stores a new password hash and revokes every refresh token
// of the user in one transaction, so no session outlives the old password.
// tokenVersion is the version the caller's session was checked at, before the
// slow bcrypt work: if it moved since (another password change, sign out
// everywhere, a suspension), nothing is saved and ErrStaleSession is returned,
// so a change authorised by the old password can't land after one that was
// meant to end that session (#888). Returns the bumped version, for the new
// session's tokens.
func (s *Store) ChangePassword(ctx context.Context, userID string, tokenVersion int, passwordHash string) (int, error) {
	var version int
	err := s.InTx(ctx, func(tx *Store) error {
		if err := tx.lockAtVersion(ctx, userID, tokenVersion); err != nil {
			return err
		}
		if _, err := tx.db.Exec(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, userID, passwordHash); err != nil {
			return mapErr(err)
		}
		if err := tx.RevokeUserRefreshTokens(ctx, userID); err != nil {
			return err
		}
		if err := tx.db.QueryRow(ctx, `SELECT token_version FROM users WHERE id = $1`, userID).Scan(&version); err != nil {
			return mapErr(err)
		}
		return tx.Audit(ctx, AuditEntry{ActorID: &userID, Action: AuditChangePassword, TargetType: AuditUser, TargetID: userID})
	})
	return version, err
}

// lockAtVersion locks the user row FOR UPDATE and returns ErrStaleSession
// unless it is still at tokenVersion (#888); a suspension bumps the version
// too. ErrNotFound for an unknown user.
func (s *Store) lockAtVersion(ctx context.Context, userID string, tokenVersion int) error {
	var current int
	err := s.db.QueryRow(ctx, `SELECT token_version FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&current)
	if err != nil {
		return mapErr(err)
	}
	if current != tokenVersion {
		return ErrStaleSession
	}
	return nil
}

// RehashPassword replaces a password hash with a stronger hash of the same
// password (#213). Sessions stay, since the password didn't change; the old
// hash must still be current, so a concurrent password change wins.
func (s *Store) RehashPassword(ctx context.Context, userID, oldHash, newHash string) error {
	_, err := s.db.Exec(ctx, `UPDATE users SET password_hash = $3 WHERE id = $1 AND password_hash = $2`,
		userID, oldHash, newHash)
	return mapErr(err)
}

// DeleteUser removes an account and the personal data hanging off it: its
// comments, saved coffees and refresh tokens (the last two cascade). An
// account that owns a shop is refused with ErrOwnsShop, since its coffees and
// public links depend on it. The user row is locked first, so a shop created
// concurrently (its foreign key check waits on the lock) can't slip in
// between the check and the delete. Returns ErrNotFound for unknown users, and
// ErrStaleSession when the account moved past tokenVersion (the version the
// caller's session was checked at, before its password check): a password
// change, sign out everywhere or suspension in between wins (#888).
func (s *Store) DeleteUser(ctx context.Context, userID string, tokenVersion int) error {
	return s.InTx(ctx, func(tx *Store) error {
		if err := tx.lockAtVersion(ctx, userID, tokenVersion); err != nil {
			return err
		}
		var owns bool
		if err := tx.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM shops WHERE owner_id = $1)`, userID).Scan(&owns); err != nil {
			return mapErr(err)
		}
		if owns {
			return ErrOwnsShop
		}
		// Recorded before the delete; the row's actor becomes NULL with it.
		if err := tx.Audit(ctx, AuditEntry{ActorID: &userID, Action: AuditDeleteAccount, TargetType: AuditUser, TargetID: userID}); err != nil {
			return err
		}
		// Their reported comments go with them, so the reports are settled
		// rather than left open on nothing in /admin (#630). An account
		// deletion can't be held up by a report: anyone could file one.
		// The comments are locked first: a report being filed holds its
		// comment FOR SHARE, so this waits for it and the UPDATE below (a
		// new statement) sees and settles it (#849); a later one finds the
		// comment gone.
		if _, err := tx.db.Exec(ctx, `SELECT 1 FROM comments WHERE user_id = $1 ORDER BY id FOR UPDATE`, userID); err != nil {
			return mapErr(err)
		}
		if _, err := tx.db.Exec(ctx, `
			UPDATE reports SET status = $2, handled_by = $1, handled_at = now()
			WHERE status = 'OPEN' AND target_type = $3
			  AND target_id IN (SELECT id FROM comments WHERE user_id = $1)`,
			userID, ReportActioned, AuditComment); err != nil {
			return mapErr(err)
		}
		if _, err := tx.db.Exec(ctx, `DELETE FROM comments WHERE user_id = $1`, userID); err != nil {
			return mapErr(err)
		}
		if _, err := tx.db.Exec(ctx, `DELETE FROM users WHERE id = $1`, userID); err != nil {
			return mapErr(err)
		}
		return nil
	})
}

// PromoteToSeller upgrades a BUYER to SELLER. ADMIN and SELLER roles are left unchanged.
func (s *Store) PromoteToSeller(ctx context.Context, userID string) error {
	_, err := s.db.Exec(ctx, `UPDATE users SET role = 'SELLER' WHERE id = $1 AND role = 'BUYER'`, userID)
	return mapErr(err)
}

// ─── Refresh tokens ───────────────────────────────────────────────────────────

// SaveRefreshToken records an issued refresh token by the hash of its JTI.
// It holds the user row FOR SHARE, so it can't interleave with
// RevokeUserRefreshTokens (#525). Sessions start through StartSession, which
// also checks the token version; this one is for tests and fixtures.
func (s *Store) SaveRefreshToken(ctx context.Context, userID, tokenHash string, expiresAt time.Time) error {
	return s.InTx(ctx, func(tx *Store) error {
		var one int
		if err := tx.db.QueryRow(ctx, `SELECT 1 FROM users WHERE id = $1 FOR SHARE`, userID).Scan(&one); err != nil {
			return mapErr(err)
		}
		_, err := tx.db.Exec(ctx, `
			INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
			userID, tokenHash, expiresAt)
		return mapErr(err)
	})
}

// StartSession records the refresh token of a new session (login, register,
// password change) for a user read at tokenVersion. If the version has moved
// since (a password change, sign-out-everywhere or suspension committed after
// the caller read the user), nothing is saved and ErrStaleSession is returned:
// otherwise a login that checked the old password a moment before the change
// would keep a session the change was meant to end (#525). The user row is held
// FOR SHARE until commit, so a concurrent revoke waits for this insert and then
// revokes it.
func (s *Store) StartSession(ctx context.Context, userID string, tokenVersion int, tokenHash string, expiresAt time.Time) error {
	return s.InTx(ctx, func(tx *Store) error {
		var current int
		err := tx.db.QueryRow(ctx, `SELECT token_version FROM users WHERE id = $1 FOR SHARE`, userID).Scan(&current)
		if err != nil {
			return mapErr(err)
		}
		if current != tokenVersion {
			return ErrStaleSession
		}
		_, err = tx.db.Exec(ctx, `
			INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
			userID, tokenHash, expiresAt)
		return mapErr(err)
	})
}

// LockCurrentUser holds the user row FOR SHARE until the transaction ends and
// returns ErrStaleSession unless the account is still at tokenVersion and not
// suspended. A write that must not outlive a suspension (createShop, #534)
// calls it first: SetUserSuspended updates the row and bumps the version, so
// it either commits before (and this refuses) or waits for this transaction
// (and then finds what it created). ErrNotFound for an unknown user.
func (s *Store) LockCurrentUser(ctx context.Context, userID string, tokenVersion int) error {
	var current int
	var suspended bool
	err := s.db.QueryRow(ctx, `SELECT token_version, suspended_at IS NOT NULL FROM users WHERE id = $1 FOR SHARE`,
		userID).Scan(&current, &suspended)
	if err != nil {
		return mapErr(err)
	}
	if suspended || current != tokenVersion {
		return ErrStaleSession
	}
	return nil
}

// RotateRefreshToken consumes the refresh token with hash oldHash and records
// its successor (newHash) in one transaction, using auth.ClassifyRefresh to
// decide what the presented token allows:
//
//   - active: the old token is revoked and points at the new one;
//   - presented again within grace of its rotation while its successor is still
//     unused (a browser aborted the refresh response): the unused successor is
//     revoked and the new token replaces it;
//   - otherwise: ErrRefreshReuse for a rotated token (possible theft; the caller
//     revokes every session) or ErrNotFound for an unknown or expired one.
//
// userID (from the verified token claims) must match the row's owner, or
// ErrNotFound is returned.
//
// The user row is held FOR SHARE first (#525): a RevokeUserRefreshTokens that
// started earlier is waited for, and then the old token reads as revoked; one
// that starts later waits for this commit and then sees the successor. Without
// it, a revoke whose snapshot predates the successor's insert left it active.
//
// It returns the user's token version as read under that lock: the version the
// successor was saved under. A revoke (sign out everywhere, password change,
// suspension) that commits after this rotation bumps it, so the caller must
// not issue an access token unless the user's current version still equals it.
func (s *Store) RotateRefreshToken(ctx context.Context, oldHash, userID, newHash string, newExpiresAt time.Time, grace time.Duration) (int, error) {
	var version int
	err := s.InTx(ctx, func(tx *Store) error {
		if err := tx.db.QueryRow(ctx, `SELECT token_version FROM users WHERE id = $1 FOR SHARE`, userID).Scan(&version); err != nil {
			return mapErr(err)
		}
		var (
			id, owner       string
			expiresAt, now  time.Time
			revokedAt       *time.Time
			replacedBy      *string
			successorActive bool
		)
		err := tx.db.QueryRow(ctx, `
			SELECT r.id, r.user_id, r.expires_at, r.revoked_at, r.replaced_by,
			       COALESCE(n.revoked_at IS NULL, false), now()
			FROM refresh_tokens r
			LEFT JOIN refresh_tokens n ON n.id = r.replaced_by
			WHERE r.token_hash = $1
			FOR UPDATE OF r`, oldHash).
			Scan(&id, &owner, &expiresAt, &revokedAt, &replacedBy, &successorActive, &now)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapErr(err)
		}
		if owner != userID {
			return ErrNotFound
		}
		state := auth.RefreshState{
			Found: true, ExpiresAt: expiresAt, RevokedAt: revokedAt,
			Rotated: replacedBy != nil, SuccessorActive: successorActive,
		}
		decision := auth.ClassifyRefresh(state, now, grace)
		if decision == auth.RefreshInvalid {
			return ErrNotFound
		}
		if decision == auth.RefreshReuse {
			return ErrRefreshReuse
		}

		// The successor carries the session's start time, so the data export
		// says when the user signed in, not when the token last rotated (#1094).
		var newID string
		if err := tx.db.QueryRow(ctx, `
			INSERT INTO refresh_tokens (user_id, token_hash, expires_at, session_started_at)
			SELECT $1, $2, $3, session_started_at FROM refresh_tokens WHERE id = $4
			RETURNING id`, owner, newHash, newExpiresAt, id).Scan(&newID); err != nil {
			return mapErr(err)
		}
		if decision == auth.RefreshGraceReplay {
			// The successor never reached the browser: retire it and point it
			// (and the replayed token) at the new token, so a further replay
			// within the same window still finds an unused successor.
			if _, err := tx.db.Exec(ctx, `
				UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2
				WHERE id = $1 AND revoked_at IS NULL`, *replacedBy, newID); err != nil {
				return mapErr(err)
			}
			_, err := tx.db.Exec(ctx, `UPDATE refresh_tokens SET replaced_by = $2 WHERE id = $1`, id, newID)
			return mapErr(err)
		}
		_, err = tx.db.Exec(ctx, `
			UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1`, id, newID)
		return mapErr(err)
	})
	if err != nil {
		return 0, err
	}
	return version, nil
}

// RevokeRefreshToken ends one session: the refresh token with hash tokenHash
// owned by userID and every token it was rotated into (a cookie can lag one
// rotation behind when the browser aborted a refresh) are revoked, and the
// revoked tokens are detached from the rotation chain. Without the detach, a
// late replay of an earlier token in the chain (inside the grace window, e.g.
// a request aborted just before logout) would find a rotated token whose
// successor is no longer active and be treated as theft, ending every other
// session; detached, it is just a revoked token and is refused. Returns how
// many tokens were revoked (0 for unknown, foreign or already-ended sessions).
//
// The user row is locked first, as in RevokeUserRefreshTokens (#525): a
// rotation holds it FOR SHARE until it commits, so the chain query (a fresh
// snapshot once the lock is granted) sees the successor it added and revokes
// it too; otherwise a refresh committing while the logout waited left its new
// token alive for seven days (#889).
func (s *Store) RevokeRefreshToken(ctx context.Context, tokenHash, userID string) (int, error) {
	var n int
	err := s.InTx(ctx, func(tx *Store) error {
		var one int
		err := tx.db.QueryRow(ctx, `SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID).Scan(&one)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // unknown user: nothing to end
		}
		if err != nil {
			return mapErr(err)
		}
		rows, err := tx.db.Query(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, replaced_by FROM refresh_tokens WHERE token_hash = $1 AND user_id = $2
				UNION
				SELECT r.id, r.replaced_by FROM refresh_tokens r JOIN chain c ON r.id = c.replaced_by
			)
			UPDATE refresh_tokens SET revoked_at = now()
			WHERE id IN (SELECT id FROM chain) AND revoked_at IS NULL
			RETURNING id`, tokenHash, userID)
		if err != nil {
			return mapErr(err)
		}
		ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return mapErr(err)
		}
		n = len(ids)
		if n == 0 {
			return nil
		}
		_, err = tx.db.Exec(ctx, `UPDATE refresh_tokens SET replaced_by = NULL WHERE replaced_by = ANY($1::uuid[])`, ids)
		return mapErr(err)
	})
	return n, err
}

// RevokeUserRefreshTokens ends every session of a user (logout everywhere,
// password change, suspected theft, suspension): all active refresh tokens are
// revoked and the token version is bumped, so access tokens already issued stop
// working for writes at once (#224). Every rotation link of the user's tokens
// is cleared too (#397): once all of them are revoked on purpose, a late replay
// of an older token in a chain must read as "revoked" (refused), not as theft —
// otherwise it would end the session issued right after, e.g. the one that just
// changed the password.
//
// The user row is locked first and the version bumped before the tokens are
// revoked (#525): rotations and new sessions hold the row FOR SHARE until they
// commit, so the revoking UPDATE (a fresh snapshot under READ COMMITTED) sees
// every token they added, and a session started for the old version is refused.
func (s *Store) RevokeUserRefreshTokens(ctx context.Context, userID string) error {
	return s.InTx(ctx, func(tx *Store) error {
		if _, err := tx.db.Exec(ctx, `UPDATE users SET token_version = token_version + 1 WHERE id = $1`, userID); err != nil {
			return mapErr(err)
		}
		_, err := tx.db.Exec(ctx, `
			UPDATE refresh_tokens SET revoked_at = coalesce(revoked_at, now()), replaced_by = NULL
			WHERE user_id = $1 AND (revoked_at IS NULL OR replaced_by IS NOT NULL)`, userID)
		return mapErr(err)
	})
}

// TokenState is what a mutation checks an access token against (#224).
type TokenState struct {
	Version   int
	Suspended bool
	Role      string
}

// UserTokenState reads a user's token version, suspension and role in one
// primary-key lookup. ErrNotFound when the account is gone.
func (s *Store) UserTokenState(ctx context.Context, userID string) (TokenState, error) {
	var t TokenState
	err := s.db.QueryRow(ctx, `SELECT token_version, suspended_at IS NOT NULL, role FROM users WHERE id = $1`, userID).
		Scan(&t.Version, &t.Suspended, &t.Role)
	return t, mapErr(err)
}

// PruneRefreshTokens deletes refresh tokens that expired before now, in
// batches of at most batch rows, and returns how many it removed. An expired
// token can never be accepted or trigger reuse detection (auth.ClassifyRefresh
// rejects it first), so its row is dead weight; every page load rotates a
// token, so without pruning the table grows with traffic.
func (s *Store) PruneRefreshTokens(ctx context.Context, batch int) (int64, error) {
	if batch <= 0 {
		return 0, errors.New("store: prune batch must be positive")
	}
	var total int64
	for {
		tag, err := s.db.Exec(ctx, `
			DELETE FROM refresh_tokens WHERE id IN (
				SELECT id FROM refresh_tokens WHERE expires_at < now() LIMIT $1)`, batch)
		if err != nil {
			return total, mapErr(err)
		}
		total += tag.RowsAffected()
		if tag.RowsAffected() < int64(batch) {
			return total, nil
		}
	}
}
