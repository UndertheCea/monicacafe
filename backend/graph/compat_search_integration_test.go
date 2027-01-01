package graph_test

import (
	"fmt"
	"testing"
	"time"
)

// TestCompatibilityCharacterSearch: search words are also tried as typed, not
// only NFKC-folded, so text a seller wrote with a compatibility character
// ("92℃", "藝伎Ⅱ", "①號") is found by searching it as it appears (#1082);
// the full-width "Ｇｕｊｉ" style fold still finds ASCII text (#521).
// Requires TEST_DATABASE_URL.
func TestCompatibilityCharacterSearch(t *testing.T) {
	url, _ := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	tag := run[len(run)-6:]
	seller, _ := register(t, url, "compat+"+run+"@example.com")
	anon := &gqlClient{t: t, url: url}
	shopName := "①號" + tag + " Roasters"
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "compat-" + run, "name": shopName, "description": "", "city": "台中市"}}, nil)
	var refs struct {
		OriginCountries   []struct{ ID string }
		ProcessingMethods []struct{ ID string }
	}
	anon.mustDo(`{ originCountries { id } processingMethods { id } }`, nil, &refs)
	var created struct{ CreateCoffee struct{ ID string } }
	seller.mustDo(`mutation($in: CreateCoffeeInput!) { createCoffee(input: $in) { id } }`,
		map[string]any{"in": withEssentials(t, map[string]any{
			"name": "藝伎Ⅱ" + tag, "description": "", "roastLevel": "LIGHT", "flavorNotes": []string{"水溫92℃" + tag},
			"originCountryId": refs.OriginCountries[0].ID, "processingMethodId": refs.ProcessingMethods[0].ID,
			"variants": []map[string]any{{"grind": "WHOLE_BEAN", "weightG": 200, "priceTwd": 400, "stock": 3}},
		})}, &created)
	seller.mustDo(`mutation($id: ID!) { publishCoffee(id: $id) { id } }`, map[string]any{"id": created.CreateCoffee.ID}, nil)

	for _, tc := range []struct {
		q    string
		want int
	}{
		{"藝伎Ⅱ" + tag, 1},
		{"92℃" + tag, 1},
		{"ｚｚｑｘ 藝伎Ⅱ" + tag, 0}, // every word must match; "zzqx" is in no field
	} {
		t.Run("coffee "+tc.q, func(t *testing.T) {
			anon.t = t
			var out struct{ Coffees struct{ Total int } }
			anon.mustDo(`query($q: String!) { coffees(filter: {search: $q}) { total } }`, map[string]any{"q": tc.q}, &out)
			if out.Coffees.Total != tc.want {
				t.Fatalf("search %q: %d coffees, want %d", tc.q, out.Coffees.Total, tc.want)
			}
		})
	}
	for _, q := range []string{"①號" + tag, "ＲＯＡＳＴＥＲＳ ①號" + tag} {
		t.Run("shop "+q, func(t *testing.T) {
			anon.t = t
			var out struct{ Shops struct{ Total int } }
			anon.mustDo(`query($q: String!) { shops(search: $q) { total } }`, map[string]any{"q": q}, &out)
			if out.Shops.Total != 1 {
				t.Fatalf("search %q: %d shops, want 1", q, out.Shops.Total)
			}
		})
	}
}
