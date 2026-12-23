package store_test

import (
	"context"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestShopUpdatedAtMovesOnlyOnChange (#897): an update that changes nothing
// (the current name sent again) leaves shops.updated_at alone, like coffees;
// a real change still moves it. Each step commits on its own.
func TestShopUpdatedAtMovesOnlyOnChange(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	v, cleanup := committedVariant(t, s, 1)
	defer cleanup()
	co, err := s.CoffeeByID(ctx, v.CoffeeID)
	if err != nil {
		t.Fatal(err)
	}
	shopID := co.ShopID
	updatedAt := func() time.Time {
		t.Helper()
		sh, err := s.ShopByID(ctx, shopID)
		if err != nil {
			t.Fatal(err)
		}
		return sh.UpdatedAt
	}
	str := func(v string) *string { return &v }
	steps := []struct {
		name  string
		p     store.UpdateShopParams
		moves bool
	}{
		{"same name again", store.UpdateShopParams{Name: str("s")}, false},
		{"same city again", store.UpdateShopParams{City: str("台北市")}, false},
		{"clear an unset logo", store.UpdateShopParams{LogoURL: str("")}, false},
		{"new name", store.UpdateShopParams{Name: str("s2")}, true},
		{"new description", store.UpdateShopParams{Description: str("d")}, true},
	}
	prev := updatedAt()
	for _, st := range steps {
		time.Sleep(10 * time.Millisecond)
		if _, err := s.UpdateShop(ctx, shopID, st.p); err != nil {
			t.Fatalf("%s: %v", st.name, err)
		}
		now := updatedAt()
		if moved := now.After(prev); moved != st.moves {
			t.Fatalf("%s: shop updated_at %v → %v, moved = %v; want %v", st.name, prev, now, moved, st.moves)
		}
		prev = now
	}
}
