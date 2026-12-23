package graph_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestFullWidthPunctuationSearch: search words are NFKC-folded (#521), so a
// coffee's flavour-note link for "黑糖（焦香）" searches "黑糖(焦香)"; it still
// finds the coffee, and a shop named with full-width brackets is found by its
// name typed either way (#861), in /admin's shop search too (#903).
// Requires TEST_DATABASE_URL.
func TestFullWidthPunctuationSearch(t *testing.T) {
	url, pool := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	seller, _ := register(t, url, "fullwidth+"+run+"@example.com")
	anon := &gqlClient{t: t, url: url}
	shopName := "寬字" + run[len(run)-6:] + "（台中）"
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "fullwidth-" + run, "name": shopName, "description": "", "city": "台中市"}}, nil)
	var refs struct {
		OriginCountries   []struct{ ID string }
		ProcessingMethods []struct{ ID string }
	}
	anon.mustDo(`{ originCountries { id } processingMethods { id } }`, nil, &refs)
	note := "黑糖" + run[len(run)-6:] + "（焦香）"
	var created struct{ CreateCoffee struct{ ID string } }
	seller.mustDo(`mutation($in: CreateCoffeeInput!) { createCoffee(input: $in) { id } }`,
		map[string]any{"in": withEssentials(t, map[string]any{
			"name": "寬字豆", "description": "", "roastLevel": "LIGHT", "flavorNotes": []string{note},
			"originCountryId": refs.OriginCountries[0].ID, "processingMethodId": refs.ProcessingMethods[0].ID,
			"variants": []map[string]any{{"grind": "WHOLE_BEAN", "weightG": 200, "priceTwd": 400, "stock": 3}},
		})}, &created)
	seller.mustDo(`mutation($id: ID!) { publishCoffee(id: $id) { id } }`, map[string]any{"id": created.CreateCoffee.ID}, nil)

	folded := "黑糖" + run[len(run)-6:] + "(焦香)"
	for _, q := range []string{folded, note} {
		t.Run("coffee "+q, func(t *testing.T) {
			anon.t = t
			var out struct{ Coffees struct{ Total int } }
			anon.mustDo(`query($q: String!) { coffees(filter: {search: $q}) { total } }`, map[string]any{"q": q}, &out)
			if out.Coffees.Total != 1 {
				t.Fatalf("search %q: %d coffees, want 1", q, out.Coffees.Total)
			}
		})
	}
	for _, q := range []string{shopName, "寬字" + run[len(run)-6:] + "(台中)"} {
		t.Run("shop "+q, func(t *testing.T) {
			anon.t = t
			var out struct{ Shops struct{ Total int } }
			anon.mustDo(`query($q: String!) { shops(search: $q) { total } }`, map[string]any{"q": q}, &out)
			if out.Shops.Total != 1 {
				t.Fatalf("search %q: %d shops, want 1", q, out.Shops.Total)
			}
		})
	}

	adminEmail := "fullwidthadmin+" + run + "@example.com"
	admin, _ := register(t, url, adminEmail)
	if _, err := store.New(pool).SetAdminRole(context.Background(), adminEmail, true); err != nil {
		t.Fatal(err)
	}
	var lg struct{ Login authPayload }
	anon.t = t
	anon.mustDo(`mutation($in: LoginInput!) { login(input: $in) { `+authFields+` } }`,
		map[string]any{"in": map[string]any{"email": adminEmail, "password": "correct-horse-battery"}}, &lg)
	admin.token = lg.Login.AccessToken
	for _, q := range []string{shopName, "寬字" + run[len(run)-6:] + "(台中)"} {
		t.Run("admin shop "+q, func(t *testing.T) {
			admin.t = t
			var out struct{ AdminShops struct{ Total int } }
			admin.mustDo(`query($q: String) { adminShops(search: $q) { total } }`, map[string]any{"q": q}, &out)
			if out.AdminShops.Total != 1 {
				t.Fatalf("admin search %q: %d shops, want 1", q, out.AdminShops.Total)
			}
		})
	}
}
