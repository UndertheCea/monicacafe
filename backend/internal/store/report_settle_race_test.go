package store_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// raceInTx runs first inside a transaction, starts second while that
// transaction is still open, waits a moment, commits, and returns second's
// result. With the locks right, second waits for the commit.
func raceInTx(t *testing.T, s *store.Store, first func(tx *store.Store) error, second func() error) error {
	t.Helper()
	ctx := context.Background()
	done := make(chan error, 1)
	err := s.InTx(ctx, func(tx *store.Store) error {
		if err := first(tx); err != nil {
			return err
		}
		go func() { done <- second() }()
		time.Sleep(300 * time.Millisecond)
		return nil // commit
	})
	if err != nil {
		t.Fatalf("first transaction: %v", err)
	}
	select {
	case err := <-done:
		return err
	case <-time.After(10 * time.Second):
		t.Fatal("second transaction never finished")
		return nil
	}
}

func openReports(t *testing.T, s *store.Store, targetID string) int {
	t.Helper()
	var n int
	if err := s.RawDB().QueryRow(context.Background(),
		`SELECT count(*) FROM reports WHERE target_id = $1 AND status = 'OPEN'`, targetID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// TestDeleteUserSettlesRacingReport (#849): a report on a comment, filed while
// its author deletes their account, never stays OPEN once the comment is gone.
func TestDeleteUserSettlesRacingReport(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	t.Run("report first", func(t *testing.T) {
		author, reporter, id := commentFixture(t, s, "delrep")
		err := raceInTx(t, s,
			func(tx *store.Store) error { return tx.CreateReport(ctx, reporter, "COMMENT", id, "SPAM", "") },
			func() error { return s.DeleteUser(ctx, author, tokenVersionOf(t, s, author)) })
		if err != nil {
			t.Fatalf("DeleteUser: %v", err)
		}
		if n := openReports(t, s, id); n != 0 {
			t.Fatalf("%d open report(s) left on the deleted comment", n)
		}
	})
	t.Run("delete first", func(t *testing.T) {
		author, reporter, id := commentFixture(t, s, "repdel")
		err := raceInTx(t, s,
			func(tx *store.Store) error { return tx.DeleteUser(ctx, author, tokenVersionOf(t, s, author)) },
			func() error { return s.CreateReport(ctx, reporter, "COMMENT", id, "SPAM", "") })
		if !errors.Is(err, store.ErrNotFound) {
			t.Fatalf("CreateReport after the delete: %v, want ErrNotFound", err)
		}
		if n := openReports(t, s, id); n != 0 {
			t.Fatalf("%d open report(s) left on the deleted comment", n)
		}
	})
}

// TestReportRacingSettle (#849): a report on a coffee or shop, filed while an
// admin takes the coffee down or suspends the shop (which settles the
// target's reports, #610), never stays OPEN, whichever commits first.
func TestReportRacingSettle(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	targets := []struct {
		kind   string
		settle func(tx *store.Store, actor, id string) error
	}{
		{"COFFEE", func(tx *store.Store, actor, id string) error {
			if _, err := tx.AdminUnpublishCoffee(ctx, actor, id, "race"); err != nil {
				return err
			}
			_, err := tx.ActionReportsOn(ctx, actor, store.AuditCoffee, id)
			return err
		}},
		{"SHOP", func(tx *store.Store, actor, id string) error {
			if _, err := tx.SetShopSuspended(ctx, actor, id, true, "race"); err != nil {
				return err
			}
			_, err := tx.ActionReportsOn(ctx, actor, store.AuditShop, id)
			return err
		}},
	}
	for _, tg := range targets {
		target := func(t *testing.T, tag string) (reporter, targetID string) {
			t.Helper()
			_, reporter, commentID := commentFixture(t, s, tag)
			if err := s.RawDB().QueryRow(ctx, `SELECT CASE WHEN $2 = 'COFFEE' THEN c.id ELSE c.shop_id END
				FROM comments cm JOIN coffees c ON c.id = cm.coffee_id WHERE cm.id = $1`, commentID, tg.kind).
				Scan(&targetID); err != nil {
				t.Fatal(err)
			}
			return reporter, targetID
		}
		t.Run(tg.kind+" report first", func(t *testing.T) {
			reporter, id := target(t, "rs"+strings.ToLower(tg.kind))
			err := raceInTx(t, s,
				func(tx *store.Store) error { return tx.CreateReport(ctx, reporter, tg.kind, id, "SPAM", "") },
				func() error { return s.InTx(ctx, func(tx *store.Store) error { return tg.settle(tx, reporter, id) }) })
			if err != nil {
				t.Fatalf("settle: %v", err)
			}
			if n := openReports(t, s, id); n != 0 {
				t.Fatalf("%d open report(s) left on the settled %s", n, tg.kind)
			}
		})
		t.Run(tg.kind+" settle first", func(t *testing.T) {
			reporter, id := target(t, "sr"+strings.ToLower(tg.kind))
			err := raceInTx(t, s,
				func(tx *store.Store) error { return tg.settle(tx, reporter, id) },
				func() error { return s.CreateReport(ctx, reporter, tg.kind, id, "SPAM", "") })
			if !errors.Is(err, store.ErrNotFound) {
				t.Fatalf("CreateReport after the settle: %v, want ErrNotFound", err)
			}
			if n := openReports(t, s, id); n != 0 {
				t.Fatalf("%d open report(s) left on the settled %s", n, tg.kind)
			}
		})
	}
}
