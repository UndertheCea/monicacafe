package store_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// deleteDraftCoffee is deleteCoffee's store sequence (graph DeleteCoffee):
// lock, refuse while a report is open, delete.
var errOpenReport = errors.New("open report")

func deleteDraftCoffee(ctx context.Context, s *store.Store, id string) error {
	return s.InTx(ctx, func(tx *store.Store) error {
		if _, err := tx.LockCoffee(ctx, id); err != nil {
			return err
		}
		if open, err := tx.CoffeeHasOpenReports(ctx, id); err != nil {
			return err
		} else if open {
			return errOpenReport
		}
		_, err := tx.DeleteCoffee(ctx, id)
		return err
	})
}

// TestReportBlocksCoffeeDelete (#819): while a report on a coffee, or on one
// of its comments, is being filed, deleting the coffee waits for it and then
// sees it, so the coffee (and the comment) stay.
func TestReportBlocksCoffeeDelete(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	for _, target := range []string{"COFFEE", "COMMENT"} {
		t.Run(target, func(t *testing.T) {
			_, reporter, commentID := commentFixture(t, s, "del"+strings.ToLower(target))
			c, err := s.CommentByID(ctx, commentID)
			if err != nil {
				t.Fatal(err)
			}
			coffeeID := c.CoffeeID
			if _, err := s.RawDB().Exec(ctx, `UPDATE coffees SET is_published = false WHERE id = $1`, coffeeID); err != nil {
				t.Fatal(err)
			}
			targetID := coffeeID
			if target == "COMMENT" {
				targetID = commentID
			}
			done := make(chan error, 1)
			err = s.InTx(ctx, func(tx *store.Store) error {
				if err := tx.CreateReport(ctx, reporter, target, targetID, "SPAM", ""); err != nil {
					return err
				}
				go func() { done <- deleteDraftCoffee(ctx, s, coffeeID) }()
				select {
				case err := <-done:
					t.Errorf("the delete finished before the report committed: %v", err)
				case <-time.After(300 * time.Millisecond):
				}
				return nil // commit
			})
			if err != nil {
				t.Fatal(err)
			}
			select {
			case err := <-done:
				if !errors.Is(err, errOpenReport) {
					t.Errorf("after the report committed: %v, want the open-report refusal", err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("the delete never finished")
			}
			if _, err := s.CoffeeByID(ctx, coffeeID); err != nil {
				t.Errorf("coffee after: %v; want it kept", err)
			}
		})
	}
}

// TestReportOnDeletedCoffee (#819): a report on a coffee deleted first is
// ErrNotFound and leaves no report behind.
func TestReportOnDeletedCoffee(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	_, reporter, commentID := commentFixture(t, s, "delgone")
	c, err := s.CommentByID(ctx, commentID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.RawDB().Exec(ctx, `UPDATE coffees SET is_published = false WHERE id = $1`, c.CoffeeID); err != nil {
		t.Fatal(err)
	}
	if err := deleteDraftCoffee(ctx, s, c.CoffeeID); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateReport(ctx, reporter, "COFFEE", c.CoffeeID, "SPAM", ""); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("CreateReport on a deleted coffee: %v, want ErrNotFound", err)
	}
	var n int
	if err := s.RawDB().QueryRow(ctx, `SELECT count(*) FROM reports WHERE target_id = $1`, c.CoffeeID).Scan(&n); err != nil || n != 0 {
		t.Fatalf("reports left behind: %d (%v)", n, err)
	}
}

// TestReportOnArchivedCoffee (#1031): deleteCoffee archives a coffee that is
// referenced instead of deleting it; a report racing it then finds it gone
// rather than leaving an OPEN report on a coffee no page shows.
func TestReportOnArchivedCoffee(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	_, reporter, commentID := commentFixture(t, s, "archgone")
	c, err := s.CommentByID(ctx, commentID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.RawDB().Exec(ctx, `UPDATE coffees SET is_published = false, archived_at = now() WHERE id = $1`, c.CoffeeID); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateReport(ctx, reporter, "COFFEE", c.CoffeeID, "SPAM", ""); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("CreateReport on an archived coffee: %v, want ErrNotFound", err)
	}
	var n int
	if err := s.RawDB().QueryRow(ctx, `SELECT count(*) FROM reports WHERE target_id = $1`, c.CoffeeID).Scan(&n); err != nil || n != 0 {
		t.Fatalf("reports left behind: %d (%v)", n, err)
	}
}
