package store_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestPopularityCounters (#811): coffees.comment_count / save_count and
// shops.follower_count (migration 036) equal the live counts the loaders take
// (suspended accounts left out, #327) after every kind of change: insert,
// delete, suspend, unsuspend, and deleting an active or a suspended account.
func TestPopularityCounters(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())

	err := s.InTx(ctx, func(tx *store.Store) error {
		shops := seedShops(t, ctx, tx, suffix, []struct {
			name              string
			published, drafts int
		}{{"cnt " + suffix, 1, 0}})
		shopID := shops[0]
		list, _, err := tx.ListCoffees(ctx, store.CoffeeFilter{ShopID: &shopID}, store.SortNewest, 1, 0)
		if err != nil || len(list) != 1 {
			t.Fatalf("seed coffee: %v (%d)", err, len(list))
		}
		coffeeID := list[0].ID
		db := tx.RawDB()

		var users []string
		for i := range 3 {
			u, err := tx.CreateUser(ctx, fmt.Sprintf("pop-%s-%d@example.test", suffix, i), "x", "p")
			if err != nil {
				return err
			}
			users = append(users, u.ID)
		}
		suspend := func(i int, on bool) {
			t.Helper()
			if _, err := db.Exec(ctx, `UPDATE users SET suspended_at = CASE WHEN $2 THEN now() END WHERE id = $1`, users[i], on); err != nil {
				t.Fatal(err)
			}
		}
		// everything adds a comment, a save and a follow by user i.
		everything := func(i int) {
			t.Helper()
			if _, err := tx.CreateComment(ctx, users[i], coffeeID, "hi "+suffix); err != nil {
				t.Fatal(err)
			}
			if err := tx.SaveCoffee(ctx, users[i], coffeeID); err != nil {
				t.Fatal(err)
			}
			if err := tx.FollowShop(ctx, users[i], shopID); err != nil {
				t.Fatal(err)
			}
		}

		steps := []struct {
			name string
			do   func()
			want int // each of the three counters
		}{
			{"none", func() {}, 0},
			{"three accounts", func() { everything(0); everything(1); everything(2) }, 3},
			{"saving / following again changes nothing", func() {
				if err := tx.SaveCoffee(ctx, users[0], coffeeID); err != nil {
					t.Fatal(err)
				}
				if err := tx.FollowShop(ctx, users[0], shopID); err != nil {
					t.Fatal(err)
				}
			}, 3},
			{"suspend one", func() { suspend(1, true) }, 2},
			{"suspend again", func() {
				if _, err := db.Exec(ctx, `UPDATE users SET suspended_at = now() WHERE id = $1`, users[1]); err != nil {
					t.Fatal(err)
				}
			}, 2},
			{"suspended account's rows deleted", func() {
				if _, err := db.Exec(ctx, `DELETE FROM comments WHERE user_id = $1`, users[1]); err != nil {
					t.Fatal(err)
				}
				if err := tx.UnsaveCoffee(ctx, users[1], coffeeID); err != nil {
					t.Fatal(err)
				}
				if err := tx.UnfollowShop(ctx, users[1], shopID); err != nil {
					t.Fatal(err)
				}
			}, 2},
			{"unsuspended with nothing left", func() { suspend(1, false) }, 2},
			{"suspended account acts", func() { suspend(1, true); everything(1) }, 2},
			{"unsuspend", func() { suspend(1, false) }, 3},
			{"suspend, then delete the account", func() {
				suspend(1, true)
				if err := tx.DeleteUser(ctx, users[1], tokenVersionOf(t, tx, users[1])); err != nil {
					t.Fatal(err)
				}
			}, 2},
			{"delete an active account", func() {
				if err := tx.DeleteUser(ctx, users[2], tokenVersionOf(t, tx, users[2])); err != nil {
					t.Fatal(err)
				}
			}, 1},
			{"delete, unsave, unfollow", func() {
				if _, err := db.Exec(ctx, `DELETE FROM comments WHERE user_id = $1`, users[0]); err != nil {
					t.Fatal(err)
				}
				if err := tx.UnsaveCoffee(ctx, users[0], coffeeID); err != nil {
					t.Fatal(err)
				}
				if err := tx.UnfollowShop(ctx, users[0], shopID); err != nil {
					t.Fatal(err)
				}
			}, 0},
		}
		for _, st := range steps {
			st.do()
			var comments, saves, followers int
			if err := db.QueryRow(ctx, `SELECT c.comment_count, c.save_count, s.follower_count
				FROM coffees c JOIN shops s ON s.id = c.shop_id WHERE c.id = $1`, coffeeID).
				Scan(&comments, &saves, &followers); err != nil {
				t.Fatal(err)
			}
			if comments != st.want || saves != st.want || followers != st.want {
				t.Fatalf("%s: counters comments %d saves %d followers %d, want %d", st.name, comments, saves, followers, st.want)
			}
			liveC, err := tx.CommentCountsByCoffeeIDs(ctx, []string{coffeeID})
			if err != nil {
				t.Fatal(err)
			}
			liveS, err := tx.SaveCountsByCoffeeIDs(ctx, []string{coffeeID})
			if err != nil {
				t.Fatal(err)
			}
			liveF, err := tx.FollowerCountsByShopIDs(ctx, []string{shopID})
			if err != nil {
				t.Fatal(err)
			}
			if liveC[coffeeID] != comments || liveS[coffeeID] != saves || liveF[shopID] != followers {
				t.Fatalf("%s: live counts %d / %d / %d differ from the counters", st.name, liveC[coffeeID], liveS[coffeeID], liveF[shopID])
			}
		}

		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}
