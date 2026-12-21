package store_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestPopularityCountersRaceSuspension (#848): a comment, save and follow
// that commit while their author is being suspended or reinstated leave the
// counters equal to a recount, whichever of the two transactions writes first.
// Before migration 039 the trigger read suspended_at without a lock, so the
// counters ended one off. The rows are committed and stay behind (use
// TEST_DATABASE_URL's own database).
func TestPopularityCountersRaceSuspension(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	cases := []struct {
		name          string
		suspendBefore bool // the account's state before the race
		suspendFirst  bool // which transaction writes (and holds its lock) first
		want          int  // each counter afterwards
	}{
		{"suspend first, then act", false, true, 0},
		{"act first, then suspend", false, false, 0},
		{"reinstate first, then act", true, true, 1},
		{"act first, then reinstate", true, false, 1},
	}
	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			suffix := fmt.Sprintf("race%d-%d", i, time.Now().UnixNano())
			shops := seedShops(t, ctx, s, suffix, []struct {
				name              string
				published, drafts int
			}{{"cntrace " + suffix, 1, 0}})
			shopID := shops[0]
			list, _, err := s.ListCoffees(ctx, store.CoffeeFilter{ShopID: &shopID}, store.SortNewest, 1, 0)
			if err != nil || len(list) != 1 {
				t.Fatalf("seed coffee: %v (%d)", err, len(list))
			}
			coffeeID := list[0].ID
			u, err := s.CreateUser(ctx, "cntrace-"+suffix+"@example.test", "x", "p")
			if err != nil {
				t.Fatal(err)
			}
			setSuspended := func(db store.DB, on bool) error {
				_, err := db.Exec(ctx, `UPDATE users SET suspended_at = CASE WHEN $2 THEN now() END WHERE id = $1`, u.ID, on)
				return err
			}
			act := func(tx *store.Store) error {
				if _, err := tx.CreateComment(ctx, u.ID, coffeeID, "race "+suffix); err != nil {
					return err
				}
				if err := tx.SaveCoffee(ctx, u.ID, coffeeID); err != nil {
					return err
				}
				return tx.FollowShop(ctx, u.ID, shopID)
			}
			if tc.suspendBefore {
				if err := setSuspended(s.RawDB(), true); err != nil {
					t.Fatal(err)
				}
			}

			// The first transaction writes and stays open while the second
			// starts; then it commits and the second one finishes.
			first := func(tx *store.Store) error { return act(tx) }
			second := func() error { return setSuspended(s.RawDB(), !tc.suspendBefore) }
			if tc.suspendFirst {
				first = func(tx *store.Store) error { return setSuspended(tx.RawDB(), !tc.suspendBefore) }
				second = func() error { return s.InTx(ctx, act) }
			}
			done := make(chan error, 1)
			err = s.InTx(ctx, func(tx *store.Store) error {
				if err := first(tx); err != nil {
					return err
				}
				go func() { done <- second() }()
				time.Sleep(300 * time.Millisecond)
				return nil // commit
			})
			if err != nil {
				t.Fatal(err)
			}
			select {
			case err := <-done:
				if err != nil {
					t.Fatalf("second transaction: %v", err)
				}
			case <-time.After(10 * time.Second):
				t.Fatal("second transaction never finished")
			}

			var comments, saves, followers int
			if err := s.RawDB().QueryRow(ctx, `SELECT c.comment_count, c.save_count, s.follower_count
				FROM coffees c JOIN shops s ON s.id = c.shop_id WHERE c.id = $1`, coffeeID).
				Scan(&comments, &saves, &followers); err != nil {
				t.Fatal(err)
			}
			if comments != tc.want || saves != tc.want || followers != tc.want {
				t.Fatalf("counters comments %d saves %d followers %d, want %d", comments, saves, followers, tc.want)
			}
			liveC, err := s.CommentCountsByCoffeeIDs(ctx, []string{coffeeID})
			if err != nil {
				t.Fatal(err)
			}
			liveS, err := s.SaveCountsByCoffeeIDs(ctx, []string{coffeeID})
			if err != nil {
				t.Fatal(err)
			}
			liveF, err := s.FollowerCountsByShopIDs(ctx, []string{shopID})
			if err != nil {
				t.Fatal(err)
			}
			if liveC[coffeeID] != comments || liveS[coffeeID] != saves || liveF[shopID] != followers {
				t.Fatalf("live counts %d / %d / %d differ from the counters", liveC[coffeeID], liveS[coffeeID], liveF[shopID])
			}
		})
	}
}
