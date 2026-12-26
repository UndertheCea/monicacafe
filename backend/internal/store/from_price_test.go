package store_test

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// fromPrice reads coffees.from_price (migration 038) and the live minimum the
// price join used to compute, so a test can check they agree.
func fromPrice(t *testing.T, s *store.Store, coffeeID string) (stored, live *int64, updatedAt time.Time) {
	t.Helper()
	err := s.RawDB().QueryRow(context.Background(), `
		SELECT c.from_price, (SELECT min(v.price_twd) FROM variants v
		  WHERE v.coffee_id = c.id AND v.is_available AND v.stock > 0 AND v.price_twd >= 1), c.updated_at
		FROM coffees c WHERE c.id = $1`, coffeeID).Scan(&stored, &live, &updatedAt)
	if err != nil {
		t.Fatal(err)
	}
	return stored, live, updatedAt
}

func showPrice(p *int64) string {
	if p == nil {
		return "NULL"
	}
	return fmt.Sprint(*p)
}

// TestFromPriceFollowsOptions (#815): after every kind of committed option
// write, coffees.from_price equals the cheapest buyable option (NULL when sold
// out), and a sale or restock that changes it doesn't move updated_at.
func TestFromPriceFollowsOptions(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	v, cleanup := committedVariant(t, s, 2) // NT$450 × 2
	defer cleanup()
	var second *store.Variant
	p := func(n int64) *int64 { return &n }
	off, on := false, true
	steps := []struct {
		name      string
		run       func() error
		want      *int64
		movesEdit bool // a seller edit: updated_at moves (026)
	}{
		{"start", func() error { return nil }, p(450), false},
		{"sale leaves stock", func() error { return s.ReserveStock(ctx, v.ID, 1) }, p(450), false},
		{"sell-out", func() error { return s.ReserveStock(ctx, v.ID, 1) }, nil, false},
		{"restock", func() error { return s.ReleaseStock(ctx, v.ID, 3) }, p(450), false},
		{"price change", func() error {
			_, err := s.UpdateVariant(ctx, v.ID, store.UpdateVariantParams{PriceTWD: p(480)})
			return err
		}, p(480), true},
		{"cheaper option added", func() (err error) {
			second, err = s.AddVariant(ctx, v.CoffeeID, store.CreateVariantParams{Grind: "WHOLE_BEAN", WeightG: 100, PriceTWD: 260, Stock: 1})
			return err
		}, p(260), true},
		{"cheaper option unavailable", func() error {
			_, err := s.UpdateVariant(ctx, second.ID, store.UpdateVariantParams{IsAvailable: &off})
			return err
		}, p(480), true},
		{"available again", func() error {
			_, err := s.UpdateVariant(ctx, second.ID, store.UpdateVariantParams{IsAvailable: &on})
			return err
		}, p(260), true},
		{"cheaper option sells out", func() error { return s.ReserveStock(ctx, second.ID, 1) }, p(480), false},
		{"sold-out option's price", func() error {
			_, err := s.UpdateVariant(ctx, second.ID, store.UpdateVariantParams{PriceTWD: p(90)})
			return err
		}, p(480), true},
		{"cheaper option deleted", func() error {
			_, err := s.DeleteVariant(ctx, second.ID)
			return err
		}, p(480), true},
		{"last option archived", func() error { return s.ArchiveVariant(ctx, v.ID) }, nil, true},
	}
	_, _, prev := fromPrice(t, s, v.CoffeeID)
	for _, st := range steps {
		time.Sleep(5 * time.Millisecond)
		if err := st.run(); err != nil {
			t.Fatalf("%s: %v", st.name, err)
		}
		stored, live, at := fromPrice(t, s, v.CoffeeID)
		if showPrice(stored) != showPrice(st.want) || showPrice(stored) != showPrice(live) {
			t.Fatalf("%s: from_price = %s, live minimum %s, want %s", st.name, showPrice(stored), showPrice(live), showPrice(st.want))
		}
		if moved := at.After(prev); moved != st.movesEdit {
			t.Fatalf("%s: updated_at moved = %v, want %v", st.name, moved, st.movesEdit)
		}
		prev = at
	}
}

// TestFromPriceAtCommit (#815): the trigger runs at commit, so a transaction
// that sells out an option doesn't lock the coffee before then: another
// transaction can still lock it meanwhile. A rolled-back sell-out leaves the
// price alone.
func TestFromPriceAtCommit(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	v, cleanup := committedVariant(t, s, 1)
	defer cleanup()
	errStop := errors.New("stop")
	err := s.InTx(ctx, func(tx *store.Store) error {
		if err := tx.ReserveStock(ctx, v.ID, 1); err != nil {
			return err
		}
		// The coffee is still free for a seller's edit (NOWAIT fails if not).
		if _, err := s.RawDB().Exec(ctx, `SELECT 1 FROM coffees WHERE id = $1 FOR UPDATE NOWAIT`, v.CoffeeID); err != nil {
			return fmt.Errorf("coffee locked before commit: %w", err)
		}
		return errStop
	})
	if !errors.Is(err, errStop) {
		t.Fatal(err)
	}
	if stored, _, _ := fromPrice(t, s, v.CoffeeID); showPrice(stored) != "450" {
		t.Fatalf("after rollback from_price = %s, want 450", showPrice(stored))
	}
}

// TestFromPriceCheckoutsDontDeadlock (#815): two checkouts that each sell out
// one option of the same two coffees, listed in opposite orders, commit at the
// same moment. Their from_price updates lock the coffees in one order
// (ReserveLines goes by coffee), so neither is a deadlock victim, and both
// coffees end sold out with a NULL price.
func TestFromPriceCheckoutsDontDeadlock(t *testing.T) {
	defer store.NoTxRetryForTest()() // a deadlock here must fail, not retry (#953)
	s := testStore(t)
	ctx := context.Background()
	for round := range 8 {
		x, cleanX := committedVariant(t, s, 1)
		y, cleanY := committedVariant(t, s, 1)
		x2, err := s.AddVariant(ctx, x.CoffeeID, store.CreateVariantParams{Grind: "WHOLE_BEAN", WeightG: 100, PriceTWD: 300, Stock: 1})
		if err != nil {
			t.Fatal(err)
		}
		y2, err := s.AddVariant(ctx, y.CoffeeID, store.CreateVariantParams{Grind: "WHOLE_BEAN", WeightG: 100, PriceTWD: 300, Stock: 1})
		if err != nil {
			t.Fatal(err)
		}
		orders := [][]store.StockLine{
			{{VariantID: x.ID, Quantity: 1}, {VariantID: y.ID, Quantity: 1}},
			{{VariantID: y2.ID, Quantity: 1}, {VariantID: x2.ID, Quantity: 1}},
		}
		var ready, wg sync.WaitGroup
		ready.Add(2)
		errs := make([]error, 2)
		for i, lines := range orders {
			wg.Add(1)
			go func() {
				defer wg.Done()
				errs[i] = s.InTx(ctx, func(tx *store.Store) error {
					_, err := tx.ReserveLines(ctx, lines)
					ready.Done()
					ready.Wait() // both hold their options; both commit now
					return err
				})
			}()
		}
		wg.Wait()
		for i, err := range errs {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "40P01" {
				t.Fatalf("round %d: checkout %d was a deadlock victim: %v", round, i, err)
			}
			if err != nil {
				t.Fatalf("round %d: checkout %d: %v", round, i, err)
			}
		}
		for _, id := range []string{x.CoffeeID, y.CoffeeID} {
			if stored, live, _ := fromPrice(t, s, id); stored != nil || live != nil {
				t.Fatalf("round %d: sold-out coffee has from_price %s (live %s)", round, showPrice(stored), showPrice(live))
			}
		}
		cleanX()
		cleanY()
	}
}
