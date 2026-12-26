package store_test

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestInTxRetriesDeadlock (#953): two transactions that lock two rows in
// opposite orders deadlock; Postgres aborts one, and InTx runs it again, so
// both succeed instead of one answering INTERNAL.
func TestInTxRetriesDeadlock(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	var ids [2]string
	for i := range ids {
		u, err := s.CreateUser(ctx, fmt.Sprintf("txretry%d-%d@example.test", i, time.Now().UnixNano()), "x", "t")
		if err != nil {
			t.Fatal(err)
		}
		ids[i] = u.ID
	}
	var both sync.WaitGroup // the first attempts meet after their first lock
	both.Add(2)
	var runs atomic.Int32
	lockBoth := func(first, second string) error {
		var once sync.Once
		return s.InTx(ctx, func(tx *store.Store) error {
			runs.Add(1)
			var one int
			if err := tx.RawDB().QueryRow(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, first).Scan(&one); err != nil {
				return err
			}
			once.Do(func() { both.Done(); both.Wait() })
			return tx.RawDB().QueryRow(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, second).Scan(&one)
		})
	}
	errs := make(chan error, 2)
	go func() { errs <- lockBoth(ids[0], ids[1]) }()
	go func() { errs <- lockBoth(ids[1], ids[0]) }()
	for range 2 {
		if err := <-errs; err != nil {
			t.Fatalf("InTx: %v", err)
		}
	}
	if n := runs.Load(); n < 3 {
		t.Fatalf("%d runs; want a deadlock and a retry (≥ 3)", n)
	}
}
