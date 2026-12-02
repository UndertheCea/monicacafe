package store_test

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestPruneStaleCartLines (#291): lines untouched for 90 days go, newer ones
// stay; touching a line (any write) restarts its clock.
func TestPruneStaleCartLines(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	v, cleanup := committedVariant(t, s, 50)
	defer cleanup()
	db := s.RawDB()
	var buyers []string
	defer func() {
		_, _ = db.Exec(ctx, `DELETE FROM users WHERE id = ANY($1::uuid[])`, buyers)
	}()
	ages := []struct {
		name string
		age  time.Duration
		kept bool
	}{
		{"today", 0, true},
		{"89 days", 89 * 24 * time.Hour, true},
		{"91 days", 91 * 24 * time.Hour, false},
		{"two years", 2 * 365 * 24 * time.Hour, false},
	}
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	for i, a := range ages {
		u, err := s.CreateUser(ctx, fmt.Sprintf("prune-%s-%d@example.test", suffix, i), "x", "p")
		if err != nil {
			t.Fatal(err)
		}
		buyers = append(buyers, u.ID)
		if err := s.SetCartLine(ctx, u.ID, v.ID, 1, 450); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, `UPDATE cart_items SET updated_at = now() - $2::interval WHERE user_id = $1`,
			u.ID, fmt.Sprintf("%d seconds", int64(a.age.Seconds()))); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.PruneStaleCartLines(ctx, store.CartLineMaxAge, 1000); err != nil {
		t.Fatal(err)
	}
	for i, a := range ages {
		lines, err := s.CartLines(ctx, buyers[i])
		if err != nil {
			t.Fatal(err)
		}
		if kept := len(lines) == 1; kept != a.kept {
			t.Errorf("%s: kept = %v, want %v", a.name, kept, a.kept)
		}
	}
}

// TestPruneStaleCartLinesBatches: more stale lines than one batch are all
// removed in one call, fresh ones stay, and a non-positive batch is refused.
func TestPruneStaleCartLinesBatches(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	v, cleanup := committedVariant(t, s, 50)
	defer cleanup()
	db := s.RawDB()
	var buyers []string
	defer func() {
		_, _ = db.Exec(ctx, `DELETE FROM users WHERE id = ANY($1::uuid[])`, buyers)
	}()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	const stale, fresh = 5, 2
	for i := 0; i < stale+fresh; i++ {
		u, err := s.CreateUser(ctx, fmt.Sprintf("prune-batch-%s-%d@example.test", suffix, i), "x", "p")
		if err != nil {
			t.Fatal(err)
		}
		buyers = append(buyers, u.ID)
		if err := s.SetCartLine(ctx, u.ID, v.ID, 1, 450); err != nil {
			t.Fatal(err)
		}
		if i < stale {
			if _, err := db.Exec(ctx, `UPDATE cart_items SET updated_at = now() - interval '100 days' WHERE user_id = $1`, u.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, batch := range []int{0, -1} {
		if _, err := s.PruneStaleCartLines(ctx, store.CartLineMaxAge, batch); err == nil {
			t.Errorf("batch %d: want an error", batch)
		}
	}
	n, err := s.PruneStaleCartLines(ctx, store.CartLineMaxAge, 2)
	if err != nil {
		t.Fatal(err)
	}
	if n < stale {
		t.Errorf("total = %d, want at least %d", n, stale)
	}
	for i, id := range buyers {
		lines, err := s.CartLines(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if want := i >= stale; (len(lines) == 1) != want {
			t.Errorf("buyer %d: kept = %v, want %v", i, len(lines) == 1, want)
		}
	}
}

// A max age under one second would match every line; it is refused before
// any query, so this needs no database (#576).
func TestPruneStaleCartLinesRefusesTinyMaxAge(t *testing.T) {
	cases := []struct {
		name   string
		maxAge time.Duration
	}{
		{"zero", 0},
		{"negative", -time.Hour},
		{"under a second", 500 * time.Millisecond},
	}
	s := &store.Store{}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if n, err := s.PruneStaleCartLines(context.Background(), tc.maxAge, 100); err == nil || n != 0 {
				t.Fatalf("PruneStaleCartLines(%v) = %d, %v; want 0 and an error", tc.maxAge, n, err)
			}
		})
	}
}

// TestPruneSkipsLineUpdatedMeanwhile (#628): a stale line that a buyer
// refreshes while the prune waits on its row lock survives. The DELETE's
// subquery picks the line from its snapshot; only a condition on the outer
// statement is re-checked against the committed update.
func TestPruneSkipsLineUpdatedMeanwhile(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	v, cleanup := committedVariant(t, s, 50)
	defer cleanup()
	db := s.RawDB()
	u, err := s.CreateUser(ctx, fmt.Sprintf("prune-race-%d@example.test", time.Now().UnixNano()), "x", "p")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = db.Exec(ctx, `DELETE FROM users WHERE id = $1`, u.ID) }()
	if err := s.SetCartLine(ctx, u.ID, v.ID, 1, 450); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `UPDATE cart_items SET updated_at = now() - interval '100 days' WHERE user_id = $1`,
		u.ID); err != nil {
		t.Fatal(err)
	}

	conn, err := pgx.Connect(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// The buyer's write, holding the row lock until it commits.
	if _, err := tx.Exec(ctx, `UPDATE cart_items SET quantity = 2, updated_at = now() WHERE user_id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}

	done := make(chan error, 1)
	go func() {
		_, err := s.PruneStaleCartLines(ctx, store.CartLineMaxAge, 1000)
		done <- err
	}()
	// Wait until the prune is blocked on the buyer's row lock.
	deadline := time.Now().Add(5 * time.Second)
	for {
		var waiting bool
		if err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_stat_activity
			WHERE wait_event_type = 'Lock' AND query LIKE '%DELETE FROM cart_items%')`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("prune never waited on the row lock")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	lines, err := s.CartLines(ctx, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != 1 || lines[0].Quantity != 2 {
		t.Fatalf("lines after prune = %+v, want the refreshed line with quantity 2", lines)
	}
}
