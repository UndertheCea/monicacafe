package graph_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/graph"
)

// TestUpdateVariantStockChanged (#791): a stock edit carrying a stale
// expectedStock is refused with STOCK_CHANGED on field "stock" and leaves the
// stock alone; with the current stock it is saved. Requires TEST_DATABASE_URL.
func TestUpdateVariantStockChanged(t *testing.T) {
	url, _ := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	seller, _ := register(t, url, "scseller+"+run+"@example.com")
	anon := &gqlClient{t: t, url: url}

	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "sc-" + run, "name": "庫存測試", "description": "", "city": "高雄市"}}, nil)
	var refs struct {
		OriginCountries   []struct{ ID string }
		ProcessingMethods []struct{ ID string }
	}
	anon.mustDo(`{ originCountries { id } processingMethods { id } }`, nil, &refs)

	const n, m = 10, 4
	var created struct {
		CreateCoffee struct {
			ID       string
			Variants []struct{ ID string }
		}
	}
	seller.mustDo(`mutation($in: CreateCoffeeInput!) { createCoffee(input: $in) { id variants { id } } }`,
		map[string]any{"in": withEssentials(t, map[string]any{
			"name": "Stock Changed", "description": "", "roastLevel": "MEDIUM", "flavorNotes": []string{"Citrus"},
			"originCountryId": refs.OriginCountries[0].ID, "processingMethodId": refs.ProcessingMethods[0].ID,
			"variants": []map[string]any{{"grind": "WHOLE_BEAN", "weightG": 200, "priceTwd": 450, "stock": n}},
		})}, &created)
	vid := created.CreateCoffee.Variants[0].ID

	const upd = `mutation($id: ID!, $in: UpdateVariantInput!) { updateVariant(id: $id, input: $in) { id stock } }`
	readStock := func() int {
		var out struct {
			Coffee struct {
				Variants []struct {
					ID    string
					Stock int
				}
			}
		}
		seller.mustDo(`query($id: ID!) { coffee(id: $id) { variants { id stock } } }`, map[string]any{"id": created.CreateCoffee.ID}, &out)
		for _, v := range out.Coffee.Variants {
			if v.ID == vid {
				return v.Stock
			}
		}
		t.Fatal("variant not found when reading back")
		return -1
	}

	// Stale: the seller thinks stock is n-1.
	r := seller.do(upd, map[string]any{"id": vid, "in": map[string]any{"stock": m, "expectedStock": n - 1}}, nil)
	if len(r.Errors) == 0 {
		t.Fatal("stale expectedStock: expected an error, got none")
	}
	if got := r.Errors[0].Extensions["code"]; got != graph.CodeStockChanged {
		t.Fatalf("code = %v, want %s (%s)", got, graph.CodeStockChanged, r.Errors[0].Message)
	}
	if got := r.Errors[0].Extensions["field"]; got != "stock" {
		t.Fatalf("field = %v, want stock", got)
	}
	if got := readStock(); got != n {
		t.Fatalf("stock after refused update = %d, want %d", got, n)
	}

	// Current: saved.
	var ok struct{ UpdateVariant struct{ Stock int } }
	seller.mustDo(upd, map[string]any{"id": vid, "in": map[string]any{"stock": m, "expectedStock": n}}, &ok)
	if ok.UpdateVariant.Stock != m {
		t.Fatalf("returned stock = %d, want %d", ok.UpdateVariant.Stock, m)
	}
	if got := readStock(); got != m {
		t.Fatalf("stock after update = %d, want %d", got, m)
	}
}
