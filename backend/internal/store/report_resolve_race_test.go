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

// twoReports files two open reports on one fresh comment, from two people.
func twoReports(t *testing.T, s *store.Store, tag string) (actor, commentID string, reports [2]string) {
	t.Helper()
	ctx := context.Background()
	_, reporter, commentID := commentFixture(t, s, tag)
	other, err := s.CreateUser(ctx, fmt.Sprintf("reporter2-%s%d@example.test", tag, time.Now().UnixNano()), "x", "r2")
	if err != nil {
		t.Fatal(err)
	}
	for i, who := range []string{reporter, other.ID} {
		if err := s.CreateReport(ctx, who, "COMMENT", commentID, "SPAM", ""); err != nil {
			t.Fatal(err)
		}
		if err := s.RawDB().QueryRow(ctx, `SELECT id FROM reports WHERE reporter_id = $1 AND target_id = $2`,
			who, commentID).Scan(&reports[i]); err != nil {
			t.Fatal(err)
		}
	}
	return reporter, commentID, reports
}

// TestResolveReportsConcurrently (#949): two admins closing the two open
// reports on one target at the same moment get one success and one
// ErrNoChange, never a deadlock (40P01 → INTERNAL). Each round starts both
// together; before the fix, a round could lock r1 / r2 and wait on each other.
func TestResolveReportsConcurrently(t *testing.T) {
	defer store.NoTxRetryForTest()() // a deadlock here must fail, not retry (#953)
	s := testStore(t)
	ctx := context.Background()
	takeDown := func(actor, id string) func(tx *store.Store) error {
		return func(tx *store.Store) error { return tx.AdminDeleteComment(ctx, actor, id, "race") }
	}
	cases := []struct {
		name       string
		remove     [2]bool
		wantStatus string
	}{
		{"dismiss + dismiss", [2]bool{false, false}, store.ReportDismissed},
		{"take down + take down", [2]bool{true, true}, store.ReportActioned},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for round := range 8 {
				actor, commentID, reports := twoReports(t, s, fmt.Sprintf("rr%d", round))
				status := tc.wantStatus
				var wg sync.WaitGroup
				start := make(chan struct{})
				errs := make([]error, 2)
				for i := range 2 {
					wg.Add(1)
					go func() {
						defer wg.Done()
						var remove func(tx *store.Store) error
						if tc.remove[i] {
							remove = takeDown(actor, commentID)
						}
						<-start
						_, _, errs[i] = s.ResolveReport(ctx, actor, reports[i], status, "race", remove)
					}()
				}
				close(start)
				wg.Wait()
				ok, noChange := 0, 0
				for _, err := range errs {
					switch {
					case err == nil:
						ok++
					case errors.Is(err, store.ErrNoChange):
						noChange++
					default:
						t.Fatalf("round %d: ResolveReport: %v", round, err)
					}
				}
				if ok != 1 || noChange != 1 {
					t.Fatalf("round %d: %d succeeded, %d already closed; want 1 and 1", round, ok, noChange)
				}
				if n := openReports(t, s, commentID); n != 0 {
					t.Fatalf("round %d: %d report(s) still open", round, n)
				}
			}
		})
	}
}

// TestResolveReportWaitsForDirectTakedown (#949): a takedown through
// resolveReport and a direct takedown of the same target take their locks in
// one order (target, then reports), so the report closes once either way.
func TestResolveReportWaitsForDirectTakedown(t *testing.T) {
	defer store.NoTxRetryForTest()() // a deadlock here must fail, not retry (#953)
	s := testStore(t)
	ctx := context.Background()
	actor, commentID, reports := twoReports(t, s, "rdirect")
	err := raceInTx(t, s,
		func(tx *store.Store) error {
			if err := tx.AdminDeleteComment(ctx, actor, commentID, "direct"); err != nil {
				return err
			}
			_, err := tx.ActionReportsOn(ctx, actor, store.AuditComment, commentID)
			return err
		},
		func() error {
			_, _, err := s.ResolveReport(ctx, actor, reports[0], store.ReportActioned, "race",
				func(tx *store.Store) error { return tx.AdminDeleteComment(ctx, actor, commentID, "race") })
			return err
		})
	if !errors.Is(err, store.ErrNoChange) {
		t.Fatalf("ResolveReport after a direct takedown: %v, want ErrNoChange", err)
	}
	if n := openReports(t, s, commentID); n != 0 {
		t.Fatalf("%d report(s) still open", n)
	}
}
