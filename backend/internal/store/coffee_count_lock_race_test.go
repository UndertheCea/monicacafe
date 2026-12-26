package store_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestCoffeeCountLockFollowRace (#965): a buyer's follow that lands between an
// owner write's LockShopForWrite and its LockShopCoffeeCount doesn't deadlock
// with it. The follow holds KEY SHARE on the shop (its foreign key) and its
// counter trigger waits on the owner's NO KEY UPDATE; a FOR UPDATE in the
// count lock then waited on the follow's KEY SHARE, and Postgres aborted one
// side (the owner's InTx ran twice, or the follow failed). The rows are
// committed and stay behind (use TEST_DATABASE_URL's own database).
func TestCoffeeCountLockFollowRace(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("cntlock-%d", time.Now().UnixNano())
	shops := seedShops(t, ctx, s, suffix, []struct {
		name              string
		published, drafts int
	}{{"cntlock " + suffix, 1, 0}})
	shopID := shops[0]
	u, err := s.CreateUser(ctx, suffix+"@example.test", "x", "p")
	if err != nil {
		t.Fatal(err)
	}

	attempts := 0
	done := make(chan error, 1)
	err = s.InTx(ctx, func(tx *store.Store) error {
		attempts++
		if _, _, err := tx.LockShopForWrite(ctx, shopID); err != nil {
			return err
		}
		if attempts == 1 {
			go func() { done <- s.FollowShop(ctx, u.ID, shopID) }()
			time.Sleep(300 * time.Millisecond) // the follow is in, its trigger waiting
		}
		n, err := tx.LockShopCoffeeCount(ctx, shopID)
		if err != nil {
			return err
		}
		if n != 1 {
			t.Errorf("coffee count = %d, want 1", n)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("follow: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("follow never finished")
	}
	if attempts != 1 {
		t.Fatalf("owner transaction ran %d times (a deadlock retried it), want 1", attempts)
	}
	var followers int
	if err := s.RawDB().QueryRow(ctx, `SELECT follower_count FROM shops WHERE id = $1`, shopID).Scan(&followers); err != nil {
		t.Fatal(err)
	}
	if followers != 1 {
		t.Fatalf("follower_count = %d, want 1", followers)
	}
}
