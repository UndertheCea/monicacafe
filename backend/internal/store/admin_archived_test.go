package store_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestAdminTakedownArchivedCoffee (#972): an archived coffee is not found for
// an admin takedown or restore, as everywhere else, not "no change".
func TestAdminTakedownArchivedCoffee(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())

	err := s.InTx(ctx, func(tx *store.Store) error {
		shops := seedShops(t, ctx, tx, suffix, []struct {
			name              string
			published, drafts int
		}{{"adm" + suffix, 2, 0}})
		list, _, err := tx.ListCoffees(ctx, store.CoffeeFilter{ShopID: &shops[0]}, store.SortNewest, 10, 0)
		if err != nil || len(list) != 2 {
			t.Fatalf("coffees: %v (%d)", err, len(list))
		}
		admin, err := tx.CreateUser(ctx, "adm-"+suffix+"@example.test", "x", "a")
		if err != nil {
			return err
		}
		live, archived := list[0].ID, list[1].ID
		if _, err := tx.RawDB().Exec(ctx, `UPDATE coffees SET archived_at = now(), is_published = false WHERE id = $1`, archived); err != nil {
			return err
		}
		cases := []struct {
			name string
			run  func() error
			want error
		}{
			{"restore a live coffee", func() error { _, err := tx.AdminRestoreCoffee(ctx, admin.ID, live, "r"); return err }, store.ErrNoChange},
			{"take down an archived coffee", func() error { _, err := tx.AdminUnpublishCoffee(ctx, admin.ID, archived, "r"); return err }, store.ErrNotFound},
			{"restore an archived coffee", func() error { _, err := tx.AdminRestoreCoffee(ctx, admin.ID, archived, "r"); return err }, store.ErrNotFound},
			{"take down a live coffee", func() error { _, err := tx.AdminUnpublishCoffee(ctx, admin.ID, live, "r"); return err }, nil},
			{"take it down again", func() error { _, err := tx.AdminUnpublishCoffee(ctx, admin.ID, live, "r"); return err }, store.ErrNoChange},
		}
		for _, c := range cases {
			if err := c.run(); !errors.Is(err, c.want) {
				t.Errorf("%s: err = %v, want %v", c.name, err, c.want)
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}
