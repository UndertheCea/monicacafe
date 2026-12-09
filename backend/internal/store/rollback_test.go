package store_test

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// A transaction whose request was abandoned (its context cancelled before the
// rollback) gives its connection back to the pool instead of costing a new
// one (#739): the ROLLBACK runs on a context the cancellation can't stop.
func TestInTxRollbackAfterCancelKeepsConnection(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping store integration test")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	bg, done := context.WithTimeout(context.Background(), 30*time.Second)
	defer done()
	pool, err := pgxpool.NewWithConfig(bg, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	s := store.New(pool)
	if err := pool.Ping(bg); err != nil {
		t.Fatal(err)
	}
	errFn := errors.New("fn failed")

	tests := []struct {
		name string
		fn   func(tx *store.Store, cancel context.CancelFunc) error
	}{
		{"cancelled before returning an error", func(_ *store.Store, cancel context.CancelFunc) error {
			cancel()
			return errFn
		}},
		{"cancelled after a query", func(tx *store.Store, cancel context.CancelFunc) error {
			if _, err := tx.OriginCountries(bg); err != nil {
				return err
			}
			cancel()
			return errFn
		}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			before := pool.Stat().NewConnsCount()
			ctx, cancel := context.WithCancel(bg)
			defer cancel()
			err := s.InTx(ctx, func(tx *store.Store) error { return tc.fn(tx, cancel) })
			if !errors.Is(err, errFn) {
				t.Fatalf("InTx error = %v, want %v", err, errFn)
			}
			// The next transaction must run on the same connection, still usable.
			if err := s.InTx(bg, func(tx *store.Store) error {
				_, err := tx.OriginCountries(bg)
				return err
			}); err != nil {
				t.Fatalf("next transaction: %v", err)
			}
			if got := pool.Stat().NewConnsCount() - before; got != 0 {
				t.Fatalf("new connections dialled = %d, want 0 (the rolled-back one was dropped)", got)
			}
		})
	}
}
