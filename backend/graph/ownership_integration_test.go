package graph_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/graph"
)

// TestSellerCannotTouchOtherShop (#792): a seller of another shop is refused
// FORBIDDEN on every coffee / option mutation, and nothing changes. Requires
// TEST_DATABASE_URL.
func TestSellerCannotTouchOtherShop(t *testing.T) {
	url, _ := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	a, _ := register(t, url, "owna+"+run+"@example.com")
	b, _ := register(t, url, "ownb+"+run+"@example.com")
	anon := &gqlClient{t: t, url: url}

	for i, c := range []*gqlClient{a, b} {
		c.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
			map[string]any{"in": map[string]any{"slug": fmt.Sprintf("own%d-%s", i, run), "name": "歸屬測試", "description": "", "city": "高雄市"}}, nil)
	}
	var refs struct {
		OriginCountries   []struct{ ID string }
		ProcessingMethods []struct{ ID string }
	}
	anon.mustDo(`{ originCountries { id } processingMethods { id } }`, nil, &refs)
	var created struct {
		CreateCoffee struct {
			ID       string
			Variants []struct{ ID string }
		}
	}
	a.mustDo(`mutation($in: CreateCoffeeInput!) { createCoffee(input: $in) { id variants { id } } }`,
		map[string]any{"in": withEssentials(t, map[string]any{
			"name": "Owned By A", "description": "", "roastLevel": "MEDIUM", "flavorNotes": []string{"Citrus"},
			"originCountryId": refs.OriginCountries[0].ID, "processingMethodId": refs.ProcessingMethods[0].ID,
			"variants": []map[string]any{{"grind": "WHOLE_BEAN", "weightG": 200, "priceTwd": 450, "stock": 7}},
		})}, &created)
	coffeeID, variantID := created.CreateCoffee.ID, created.CreateCoffee.Variants[0].ID
	a.mustDo(`mutation($id: ID!) { publishCoffee(id: $id) { id } }`, map[string]any{"id": coffeeID}, nil)

	cases := []struct {
		name, query string
		vars        map[string]any
	}{
		{"updateCoffee", `mutation($id: ID!) { updateCoffee(id: $id, input: {name: "Hijacked"}) { id } }`, map[string]any{"id": coffeeID}},
		{"unpublishCoffee", `mutation($id: ID!) { unpublishCoffee(id: $id) { id } }`, map[string]any{"id": coffeeID}},
		{"addVariant", `mutation($c: ID!, $in: VariantInput!) { addVariant(coffeeId: $c, input: $in) { id } }`,
			map[string]any{"c": coffeeID, "in": map[string]any{"grind": "FINE", "weightG": 250, "priceTwd": 500, "stock": 1}}},
		{"updateVariant", `mutation($id: ID!) { updateVariant(id: $id, input: {priceTwd: 1, stock: 0}) { id } }`, map[string]any{"id": variantID}},
		{"deleteVariant", `mutation($id: ID!) { deleteVariant(id: $id) }`, map[string]any{"id": variantID}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b.t = t
			defer func() { b.t = nil }()
			b.expectCode(graph.CodeForbidden, tc.query, tc.vars)
		})
	}
	b.t = t

	var after struct {
		Coffee struct {
			Name        string
			IsPublished bool
			Variants    []struct {
				ID       string
				PriceTwd int
				Stock    int
			}
		}
	}
	a.mustDo(`query($id: ID!) { coffee(id: $id) { name isPublished variants { id priceTwd stock } } }`, map[string]any{"id": coffeeID}, &after)
	co := after.Coffee
	if co.Name != "Owned By A" || !co.IsPublished {
		t.Fatalf("coffee changed: %+v", co)
	}
	if len(co.Variants) != 1 || co.Variants[0].ID != variantID || co.Variants[0].PriceTwd != 450 || co.Variants[0].Stock != 7 {
		t.Fatalf("options changed: %+v", co.Variants)
	}
}

// TestOtherShopDraftIsNotFound (#914): another shop's draft answers seller
// mutations NOT_FOUND, like an id that doesn't exist, so its existence can't
// be probed. Requires TEST_DATABASE_URL.
func TestOtherShopDraftIsNotFound(t *testing.T) {
	url, pool := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	a, _ := register(t, url, "drafta+"+run+"@example.com")
	b, _ := register(t, url, "draftb+"+run+"@example.com")
	anon := &gqlClient{t: t, url: url}
	a.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "drafta-" + run, "name": "草稿測試", "description": "", "city": "高雄市"}}, nil)
	var refs struct {
		OriginCountries   []struct{ ID string }
		ProcessingMethods []struct{ ID string }
	}
	anon.mustDo(`{ originCountries { id } processingMethods { id } }`, nil, &refs)
	var created struct {
		CreateCoffee struct {
			ID       string
			Variants []struct{ ID string }
		}
	}
	a.mustDo(`mutation($in: CreateCoffeeInput!) { createCoffee(input: $in) { id variants { id } } }`,
		map[string]any{"in": withEssentials(t, map[string]any{
			"name": "Draft Of A", "description": "", "roastLevel": "MEDIUM", "flavorNotes": []string{"Citrus"},
			"originCountryId": refs.OriginCountries[0].ID, "processingMethodId": refs.ProcessingMethods[0].ID,
			"variants": []map[string]any{{"grind": "WHOLE_BEAN", "weightG": 200, "priceTwd": 450, "stock": 7}},
		})}, &created)
	coffeeID, variantID := created.CreateCoffee.ID, created.CreateCoffee.Variants[0].ID

	for name, tc := range map[string]struct {
		query string
		vars  map[string]any
	}{
		"publishCoffee": {`mutation($id: ID!) { publishCoffee(id: $id) { id } }`, map[string]any{"id": coffeeID}},
		"updateVariant": {`mutation($id: ID!) { updateVariant(id: $id, input: {priceTwd: 1, stock: 0}) { id } }`, map[string]any{"id": variantID}},
	} {
		t.Run(name, func(t *testing.T) {
			b.t = t
			defer func() { b.t = nil }()
			b.expectCode(graph.CodeNotFound, tc.query, tc.vars)
		})
	}
	b.t = t
	// The answer is the same, message and all, as for ids that don't exist (#915).
	const missing = "00000000-0000-0000-0000-000000000000"
	same := func(query string, hidden, random map[string]any) {
		t.Helper()
		h, r := b.do(query, hidden, nil), b.do(query, random, nil)
		if len(h.Errors) == 0 || len(r.Errors) == 0 || h.Errors[0].Message != r.Errors[0].Message ||
			h.Errors[0].Extensions["code"] != r.Errors[0].Extensions["code"] {
			t.Fatalf("hidden %+v vs missing %+v", h.Errors, r.Errors)
		}
	}
	same(`mutation($id: ID!) { deleteVariant(id: $id) }`, map[string]any{"id": variantID}, map[string]any{"id": missing})
	same(`mutation($id: ID!) { updateVariant(id: $id, input: {stock: 1}) { id } }`, map[string]any{"id": variantID}, map[string]any{"id": missing})
	same(`mutation($id: ID!) { unpublishCoffee(id: $id) { id } }`, map[string]any{"id": coffeeID}, map[string]any{"id": missing})

	// A suspended shop reads as missing to others too (#916); its owner is
	// still told it is suspended.
	var shopID string
	if err := pool.QueryRow(context.Background(), `UPDATE shops SET suspended_at = now()
		WHERE slug = $1 RETURNING id`, "drafta-"+run).Scan(&shopID); err != nil {
		t.Fatal(err)
	}
	same(`mutation($id: ID!) { updateShop(id: $id, input: {name: "x"}) { id } }`, map[string]any{"id": shopID}, map[string]any{"id": missing})
	same(`mutation($id: ID!) { reorderShopCoffees(shopId: $id, coffeeIds: []) { id } }`, map[string]any{"id": shopID}, map[string]any{"id": missing})
	a.expectCode(graph.CodeShopSuspended, `mutation($id: ID!) { updateShop(id: $id, input: {name: "x"}) { id } }`, map[string]any{"id": shopID})
	if _, err := pool.Exec(context.Background(), `UPDATE shops SET suspended_at = NULL WHERE id = $1`, shopID); err != nil {
		t.Fatal(err)
	}
	// The owner still reaches the draft.
	a.mustDo(`mutation($id: ID!) { publishCoffee(id: $id) { id } }`, map[string]any{"id": coffeeID}, nil)
}
