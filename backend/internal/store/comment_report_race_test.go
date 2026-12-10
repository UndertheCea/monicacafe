package store_test

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// commentFixture commits a user (the author), a reporter and one comment, so
// several connections can race on it (#761). The rows stay behind like other
// integration tests' (use TEST_DATABASE_URL's own database).
func commentFixture(t *testing.T, s *store.Store, tag string) (authorID, reporterID, commentID string) {
	t.Helper()
	ctx := context.Background()
	suffix := fmt.Sprintf("%s%d", tag, time.Now().UnixNano())
	shops := seedShops(t, ctx, s, suffix, []struct {
		name              string
		published, drafts int
	}{{"race" + suffix, 1, 0}})
	list, _, err := s.ListCoffees(ctx, store.CoffeeFilter{ShopID: &shops[0]}, store.SortNewest, 10, 0)
	if err != nil || len(list) != 1 {
		t.Fatalf("coffees: %v (%d)", err, len(list))
	}
	author, err := s.CreateUser(ctx, "author-"+suffix+"@example.test", "x", "a")
	if err != nil {
		t.Fatal(err)
	}
	reporter, err := s.CreateUser(ctx, "reporter-"+suffix+"@example.test", "x", "r")
	if err != nil {
		t.Fatal(err)
	}
	c, err := s.CreateComment(ctx, author.ID, list[0].ID, "原文")
	if err != nil {
		t.Fatal(err)
	}
	return author.ID, reporter.ID, c.ID
}

// TestReportBlocksAuthorWrite (#761): while a report on a comment is being
// filed (not yet committed), the author's delete or edit waits for it and then
// sees it: ErrCommentReported, and the comment is untouched.
func TestReportBlocksAuthorWrite(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	cases := []struct {
		name string
		do   func(id string) error
	}{
		{"delete", func(id string) error { return s.DeleteOwnComment(ctx, id) }},
		{"edit", func(id string) error { _, err := s.UpdateCommentBody(ctx, id, "改寫"); return err }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, reporter, id := commentFixture(t, s, tc.name)
			done := make(chan error, 1)
			err := s.InTx(ctx, func(tx *store.Store) error {
				if err := tx.CreateReport(ctx, reporter, "COMMENT", id, "SPAM", ""); err != nil {
					return err
				}
				go func() { done <- tc.do(id) }()
				select {
				case err := <-done:
					t.Errorf("the author's write finished before the report committed: %v", err)
				case <-time.After(300 * time.Millisecond):
				}
				return nil // commit
			})
			if err != nil {
				t.Fatal(err)
			}
			select {
			case err := <-done:
				if !errors.Is(err, store.ErrCommentReported) {
					t.Errorf("after the report committed: %v, want ErrCommentReported", err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("the author's write never finished")
			}
			c, err := s.CommentByID(ctx, id)
			if err != nil || c.Body != "原文" {
				t.Errorf("comment after: %+v, %v; want it untouched", c, err)
			}
		})
	}
}

// TestReportOnDeletedComment (#761): a report on a comment deleted first is
// ErrNotFound, and leaves no report behind.
func TestReportOnDeletedComment(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	_, reporter, id := commentFixture(t, s, "gone")
	if err := s.DeleteOwnComment(ctx, id); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateReport(ctx, reporter, "COMMENT", id, "SPAM", ""); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("CreateReport on a deleted comment: %v, want ErrNotFound", err)
	}
	var n int
	if err := s.RawDB().QueryRow(ctx, `SELECT count(*) FROM reports WHERE target_id = $1`, id).Scan(&n); err != nil || n != 0 {
		t.Fatalf("reports left behind: %d (%v)", n, err)
	}
}

// TestReportRacingDelete (#761): reports and the author's delete racing never
// end with the comment gone and an open report on it.
func TestReportRacingDelete(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	for i := range 30 {
		_, reporter, id := commentFixture(t, s, fmt.Sprintf("st%d", i))
		var wg sync.WaitGroup
		var repErr, delErr error
		wg.Add(2)
		go func() { defer wg.Done(); repErr = s.CreateReport(ctx, reporter, "COMMENT", id, "SPAM", "") }()
		go func() { defer wg.Done(); delErr = s.DeleteOwnComment(ctx, id) }()
		wg.Wait()
		_, getErr := s.CommentByID(ctx, id)
		gone := errors.Is(getErr, store.ErrNotFound)
		var open int
		if err := s.RawDB().QueryRow(ctx, `SELECT count(*) FROM reports WHERE target_id = $1 AND status = 'OPEN'`, id).Scan(&open); err != nil {
			t.Fatal(err)
		}
		if gone && open > 0 {
			t.Fatalf("iteration %d: comment deleted and %d open report(s) on it (report: %v, delete: %v)", i, open, repErr, delErr)
		}
		if !gone && delErr == nil {
			t.Fatalf("iteration %d: delete succeeded but the comment is still there", i)
		}
	}
}
