package store

import (
	"context"
	"errors"
	"time"
)

// Report statuses (#225), as the reports CHECK constraint allows them.
const (
	ReportOpen      = "OPEN"
	ReportActioned  = "ACTIONED"
	ReportDismissed = "DISMISSED"
)

// Audit actions for closing a report.
const (
	AuditDismissReport = "DISMISS_REPORT"
	AuditActionReport  = "ACTION_REPORT"
)

// Report is a visitor's report of a comment, shop or coffee. ReporterID and
// HandledBy are nil once those accounts are deleted (and HandledBy while open).
type Report struct {
	ID         string
	ReporterID *string
	TargetType string // COMMENT | SHOP | COFFEE (the audit target types)
	TargetID   string
	Reason     string
	Note       string
	Status     string
	HandledBy  *string
	HandledAt  *time.Time
	CreatedAt  time.Time
}

const reportColumns = `id, reporter_id, target_type, target_id, reason, note, status, handled_by, handled_at, created_at`

func scanReport(row interface{ Scan(...any) error }) (*Report, error) {
	var r Report
	if err := row.Scan(&r.ID, &r.ReporterID, &r.TargetType, &r.TargetID, &r.Reason, &r.Note, &r.Status,
		&r.HandledBy, &r.HandledAt, &r.CreatedAt); err != nil {
		return nil, mapErr(err)
	}
	return &r, nil
}

// CreateReport files a report. A second report by the same person on the same
// target while the first is still open changes nothing (and isn't an error).
// A comment target is share-locked first (#761): the author's edit or delete
// takes FOR UPDATE on the row, so either the report commits before their
// check-and-write statement starts (and it sees the report) or the comment is
// gone and this returns ErrNotFound.
//
// The coffee (the target, or the comment's coffee) is key-share-locked first
// (#819): deleteCoffee holds LockCoffee's FOR UPDATE across its open-report
// check and the delete, so a report either commits before that lock is taken
// (and the check sees it) or finds the coffee gone (deleted, or archived
// when referenced, #1031). For a comment, KEY SHARE
// conflicts with nothing else: ordinary coffee updates and counter triggers
// don't wait. A coffee that is itself the target is held FOR SHARE instead,
// and a shop target likewise (#849; see below), so a report on it waits only
// for the few writes to that row in flight.
// Coffee before comment, the order deleteCoffee's cascade takes them in.
func (s *Store) CreateReport(ctx context.Context, reporterID, targetType, targetID, reason, note string) error {
	return s.InTx(ctx, func(tx *Store) error {
		var one int
		// A coffee or shop is held FOR SHARE, so a takedown / suspension (whose
		// UPDATE settles the target's reports in the same transaction, #610)
		// waits for an uncommitted report and then settles it too, or — when it
		// committed first — this sees the settled row and answers ErrNotFound
		// instead of leaving an OPEN report behind (#849).
		switch targetType {
		case "COFFEE":
			if err := mapErr(tx.db.QueryRow(ctx, `
				SELECT 1 FROM coffees WHERE id = $1 AND removed_at IS NULL AND archived_at IS NULL FOR SHARE`, targetID).Scan(&one)); err != nil {
				return err
			}
		case "SHOP":
			if err := mapErr(tx.db.QueryRow(ctx, `
				SELECT 1 FROM shops WHERE id = $1 AND suspended_at IS NULL FOR SHARE`, targetID).Scan(&one)); err != nil {
				return err
			}
		case "COMMENT":
			if err := mapErr(tx.db.QueryRow(ctx, `
				SELECT 1 FROM coffees WHERE id = (SELECT coffee_id FROM comments WHERE id = $1) FOR KEY SHARE`, targetID).Scan(&one)); err != nil {
				return err
			}
			if err := mapErr(tx.db.QueryRow(ctx, `SELECT 1 FROM comments WHERE id = $1 FOR SHARE`, targetID).Scan(&one)); err != nil {
				return err
			}
		}
		_, err := tx.db.Exec(ctx, `
			INSERT INTO reports (reporter_id, target_type, target_id, reason, note) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (reporter_id, target_type, target_id) WHERE status = 'OPEN' DO NOTHING`,
			reporterID, targetType, targetID, reason, note)
		return mapErr(err)
	})
}

// ReportByID fetches one report.
func (s *Store) ReportByID(ctx context.Context, id string) (*Report, error) {
	return scanReport(s.db.QueryRow(ctx, `SELECT `+reportColumns+` FROM reports WHERE id = $1`, id))
}

// Reports lists a page of reports with this status, newest first, plus the total.
func (s *Store) Reports(ctx context.Context, status string, limit, offset int) ([]*Report, int, error) {
	var (
		total int
		out   []*Report
	)
	err := s.inSnapshot(ctx, func(db DB) error {
		if err := db.QueryRow(ctx, `SELECT count(*) FROM reports WHERE status = $1`, status).Scan(&total); err != nil {
			return mapErr(err)
		}
		rows, err := db.Query(ctx, `SELECT `+reportColumns+` FROM reports WHERE status = $1
			ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, status, limit, offset)
		if err != nil {
			return mapErr(err)
		}
		defer rows.Close()
		out = []*Report{}
		for rows.Next() {
			r, err := scanReport(rows)
			if err != nil {
				return err
			}
			out = append(out, r)
		}
		return mapErr(rows.Err())
	})
	if err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// ResolveReport closes an open report, and every other open report on the
// same target, as status (ACTIONED or DISMISSED), and records it. When remove
// is set the target is taken down first, in the same transaction; a target
// that is already gone or already down (ErrNotFound / ErrNoChange) still
// closes the report. ErrNotFound for an unknown report, ErrNoChange when it
// was already closed. It also returns how many reports it closed (#336).
//
// Locks are taken in one order everywhere (#949): the target (by remove, as a
// direct takedown does), then the target's open reports by id (see
// closeReportsOn). Two admins closing two reports on one target used to lock
// r1 / r2 and then wait on each other; now the second waits for the first,
// finds its report closed and gets ErrNoChange.
func (s *Store) ResolveReport(ctx context.Context, actorID, reportID, status, reason string, remove func(tx *Store) error) (*Report, int, error) {
	var out *Report
	closed := 0
	err := s.InTx(ctx, func(tx *Store) error {
		// A report's target never changes, so it can be read unlocked.
		rep, err := tx.ReportByID(ctx, reportID)
		if err != nil {
			return err
		}
		if rep.Status != ReportOpen {
			return ErrNoChange
		}
		if remove != nil {
			if err := remove(tx); err != nil && !errors.Is(err, ErrNotFound) && !errors.Is(err, ErrNoChange) {
				return err
			}
		}
		// Re-read under the locks: a resolve that committed while this one
		// waited has closed it (and rolling back undoes remove above).
		var open bool
		if err := tx.db.QueryRow(ctx, `
			WITH locked AS (
				SELECT id FROM reports WHERE target_type = $1 AND target_id = $2 AND status = 'OPEN'
				ORDER BY id FOR UPDATE
			)
			-- count, not EXISTS: EXISTS stops at the first row and would leave the rest unlocked.
			SELECT count(*) FILTER (WHERE id = $3) > 0 FROM locked`,
			rep.TargetType, rep.TargetID, reportID).Scan(&open); err != nil {
			return mapErr(err)
		}
		if !open {
			return ErrNoChange
		}
		if closed, err = tx.closeReportsOn(ctx, actorID, rep.TargetType, rep.TargetID, status); err != nil {
			return err
		}
		action := AuditActionReport
		if status == ReportDismissed {
			action = AuditDismissReport
		}
		if err := tx.Audit(ctx, AuditEntry{ActorID: &actorID, Action: action, TargetType: rep.TargetType, TargetID: rep.TargetID, Reason: reason}); err != nil {
			return err
		}
		out, err = tx.ReportByID(ctx, reportID)
		return err
	})
	if err != nil {
		return nil, 0, err
	}
	return out, closed, nil
}

// closeReportsOn closes the open reports on one target as status. It locks
// them in id order before the UPDATE (whose own row order is unspecified), so
// two transactions closing the same reports wait rather than deadlock (#949).
func (s *Store) closeReportsOn(ctx context.Context, actorID, targetType, targetID, status string) (int, error) {
	tag, err := s.db.Exec(ctx, `
		WITH locked AS (
			SELECT id FROM reports WHERE target_type = $1 AND target_id = $2 AND status = 'OPEN'
			ORDER BY id FOR UPDATE
		)
		UPDATE reports SET status = $3, handled_by = $4, handled_at = now()
		WHERE id IN (SELECT id FROM locked)`,
		targetType, targetID, status, actorID)
	if err != nil {
		return 0, mapErr(err)
	}
	return int(tag.RowsAffected()), nil
}

// ActionReportsOn closes every open report on one target as ACTIONED by
// actorID. Admin takedowns made directly (not through resolveReport) call it in
// the takedown's transaction, so /admin doesn't keep listing reports whose
// target is already gone (#610). Returns how many it closed.
func (s *Store) ActionReportsOn(ctx context.Context, actorID, targetType, targetID string) (int, error) {
	return s.closeReportsOn(ctx, actorID, targetType, targetID, ReportActioned)
}
