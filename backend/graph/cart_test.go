package graph

import (
	"errors"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

func codeOf(err error) string {
	var ae *apiError
	if errors.As(err, &ae) {
		return ae.code
	}
	if err != nil {
		return "other"
	}
	return ""
}

func TestCartAddProblem(t *testing.T) {
	cv := func(stock int, avail, live, public bool) *store.CartVariant {
		return &store.CartVariant{Variant: store.Variant{Stock: stock, IsAvailable: avail, PriceTWD: 450}, VariantLive: live, CoffeePublic: public}
	}
	ok := cv(10, true, true, true)
	cases := []struct {
		name             string
		cv               *store.CartVariant
		have, add, lines int
		want             string
	}{
		{"first bag", ok, 0, 1, 0, ""},
		{"up to the stock", ok, 4, 6, 3, ""},
		{"past the stock", ok, 4, 7, 3, CodeBadInput},
		{"past 20 with plenty of stock", cv(500, true, true, true), 15, 6, 1, CodeBadInput},
		{"exactly 20", cv(500, true, true, true), 15, 5, 1, ""},
		{"zero", ok, 0, 0, 0, CodeBadInput},
		{"negative", ok, 0, -1, 0, CodeBadInput},
		{"sold out", cv(0, true, true, true), 0, 1, 0, CodeBadInput},
		{"off sale", cv(10, false, true, true), 0, 1, 0, CodeBadInput},
		{"archived option", cv(10, false, false, true), 0, 1, 0, CodeNotFound},
		{"draft coffee", cv(10, true, true, false), 0, 1, 0, CodeNotFound},
		{"full cart, new line", ok, 0, 1, store.MaxCartLines, CodeLimitReached},
		{"full cart, existing line", ok, 1, 1, store.MaxCartLines, ""},
		{"own shop", &store.CartVariant{Variant: ok.Variant, VariantLive: true, CoffeePublic: true, ShopOwnerID: "buyer"}, 0, 1, 0, CodeOwnShop},
		{"NT$0 option", &store.CartVariant{Variant: store.Variant{Stock: 10, IsAvailable: true}, VariantLive: true, CoffeePublic: true}, 0, 1, 0, CodeBadInput},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := codeOf(cartAddProblem(tc.cv, "buyer", tc.have, tc.add, tc.lines)); got != tc.want {
				t.Fatalf("code = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestCartUpdateProblem(t *testing.T) {
	line := func(qty, stock int, avail, live, public bool) *store.CartLine {
		return &store.CartLine{Quantity: qty, Variant: store.Variant{Stock: stock, IsAvailable: avail, PriceTWD: 450}, VariantLive: live, CoffeePublic: public}
	}
	free := line(1, 9, true, true, true)
	free.Variant.PriceTWD = 0 // the seller set the price to NT$0 after it was added (#319)
	cases := []struct {
		name string
		l    *store.CartLine
		qty  int
		want string
	}{
		{"raise within stock", line(2, 5, true, true, true), 5, ""},
		{"raise past stock", line(2, 5, true, true, true), 6, CodeBadInput},
		{"lower a sold-out line", line(3, 0, true, true, true), 1, ""},
		{"keep the same", line(3, 0, false, false, false), 3, ""},
		{"raise an archived line", line(1, 9, false, false, true), 2, CodeBadInput},
		{"raise a line whose coffee is gone", line(1, 9, true, true, false), 2, CodeBadInput},
		{"raise a line now priced NT$0", free, 2, CodeBadInput},
		{"lower a line now priced NT$0", &store.CartLine{Quantity: 3, Variant: free.Variant, VariantLive: true, CoffeePublic: true}, 1, ""},
		{"zero", line(1, 9, true, true, true), 0, CodeBadInput},
		{"21", line(1, 99, true, true, true), 21, CodeBadInput},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := codeOf(cartUpdateProblem(tc.l, tc.qty)); got != tc.want {
				t.Fatalf("code = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestBuildCart(t *testing.T) {
	line := func(id string, qty int, added, price int64, stock int, avail, live, public bool) *store.CartLine {
		return &store.CartLine{ID: id, Quantity: qty, AddedPriceTWD: added,
			Variant:     store.Variant{ID: "v" + id, CoffeeID: "c" + id, Grind: "WHOLE_BEAN", WeightG: 200, PriceTWD: price, Stock: stock, IsAvailable: avail},
			VariantLive: live, CoffeePublic: public}
	}
	cart := buildCart([]*store.CartLine{
		line("a", 2, 450, 450, 10, true, true, true), // 900
		line("b", 1, 500, 520, 3, true, true, true),  // 520, price changed
		line("c", 4, 300, 300, 2, true, true, true),  // short of stock
		line("d", 1, 300, 300, 9, true, false, true), // archived
		line("e", 1, 300, 300, 9, true, true, false), // coffee gone
		line("f", 1, 300, 300, 9, false, true, true), // off sale
	})
	if cart.SubtotalTwd != 1420 || cart.ItemCount != 3 {
		t.Fatalf("subtotal = %v, items = %d; want 1420 / 3", cart.SubtotalTwd, cart.ItemCount)
	}
	want := []struct {
		avail, changed bool
		total          int64
	}{{true, false, 900}, {true, true, 520}, {false, false, 1200}, {false, false, 300}, {false, false, 300}, {false, false, 300}}
	for i, w := range want {
		it := cart.Items[i]
		if it.Available != w.avail || it.PriceChanged != w.changed || int64(it.LineTotalTwd) != w.total {
			t.Errorf("line %s: %+v, want %+v", it.ID, it, w)
		}
	}
	// A hidden coffee's line keeps the price it was added at and shows no
	// stock, sale state or edit time of the draft (#913).
	hidden := line("h", 2, 300, 999, 9, true, true, false)
	hidden.UpdatedAt = time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	hidden.Variant.UpdatedAt = time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)
	h := buildCart([]*store.CartLine{hidden}).Items[0]
	if h.PriceTwd != 300 || h.LineTotalTwd != 600 || h.PriceChanged || h.Available ||
		h.Variant.PriceTwd != 300 || h.Variant.Stock != 0 || h.Variant.OnSale || h.Variant.IsAvailable ||
		!h.Variant.UpdatedAt.Equal(hidden.UpdatedAt) {
		t.Errorf("hidden line = %+v, variant %+v", h, h.Variant)
	}
	if empty := buildCart(nil); empty.Items == nil || len(empty.Items) != 0 || empty.SubtotalTwd != 0 {
		t.Fatalf("empty cart = %+v", empty)
	}
}

// availableOf returns the "available" extension of a cart error, or -1.
func availableOf(err error) int {
	var ae *apiError
	if errors.As(err, &ae) && ae.available != nil {
		return *ae.available
	}
	return -1
}

// TestCartAvailable (#291): a refused cart write says how many bags the line
// can still take, so the page can say "only N left".
func TestCartAvailable(t *testing.T) {
	cv := &store.CartVariant{Variant: store.Variant{Stock: 7, IsAvailable: true, PriceTWD: 450}, VariantLive: true, CoffeePublic: true}
	big := &store.CartVariant{Variant: store.Variant{Stock: 500, IsAvailable: true, PriceTWD: 450}, VariantLive: true, CoffeePublic: true}
	line := func(qty, stock int, avail bool) *store.CartLine {
		return &store.CartLine{Quantity: qty, Variant: store.Variant{Stock: stock, IsAvailable: avail, PriceTWD: 450}, VariantLive: true, CoffeePublic: true}
	}
	cases := []struct {
		name string
		err  error
		want int
	}{
		{"add past stock, empty line", cartAddProblem(cv, "b", 0, 8, 0), 7},
		{"add past stock, line holds 5", cartAddProblem(cv, "b", 5, 3, 1), 2},
		{"add when the line holds all", cartAddProblem(cv, "b", 7, 1, 1), 0},
		{"add past the 20-bag cap", cartAddProblem(big, "b", 18, 5, 1), 2},
		{"fits: no extension", cartAddProblem(cv, "b", 0, 7, 0), -1},
		{"bad quantity: no extension", cartAddProblem(cv, "b", 0, 0, 0), -1},
		{"raise past stock", cartUpdateProblem(line(2, 4, true), 6), 4},
		{"raise an off-sale line", cartUpdateProblem(line(2, 9, false), 3), 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := availableOf(tc.err); got != tc.want {
				t.Fatalf("available = %d, want %d (%v)", got, tc.want, tc.err)
			}
		})
	}
}
