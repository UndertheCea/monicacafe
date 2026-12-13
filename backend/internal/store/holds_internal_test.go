package store

import (
	"errors"
	"reflect"
	"testing"

	"github.com/google/uuid"
)

func TestHoldOrder(t *testing.T) {
	ids := map[string]string{
		"a":   "0a000000-0000-4000-8000-000000000000",
		"b":   "0b000000-0000-4000-8000-000000000000",
		"c":   "0c000000-0000-4000-8000-000000000000",
		"A":   "0A000000-0000-4000-8000-000000000000",
		"{b}": "{0b000000-0000-4000-8000-000000000000}",
		"urn": "urn:uuid:0C000000-0000-4000-8000-000000000000",
		"bad": "not-a-uuid",
	}
	l := func(id string, q int) StockLine { return StockLine{VariantID: ids[id], Quantity: q} }
	cases := []struct {
		name    string
		lines   []StockLine
		want    []int
		wantErr error
	}{
		{"empty", nil, []int{}, nil},
		{"one", []StockLine{l("b", 1)}, []int{0}, nil},
		{"sorted by variant id", []StockLine{l("c", 1), l("a", 2), l("b", 3)}, []int{1, 2, 0}, nil},
		{"same lines, other cart order, same lock order", []StockLine{l("b", 3), l("c", 1), l("a", 2)}, []int{2, 0, 1}, nil},
		{"duplicate option", []StockLine{l("a", 1), l("b", 1), l("a", 2)}, nil, ErrDuplicateLine},
		{"duplicate in another case", []StockLine{l("a", 1), l("A", 1)}, nil, ErrDuplicateLine},
		{"duplicate braced", []StockLine{l("{b}", 1), l("b", 1)}, nil, ErrDuplicateLine},
		{"mixed case sorts by value", []StockLine{l("b", 1), l("A", 1)}, []int{1, 0}, nil},
		{"urn form sorts by value", []StockLine{l("urn", 1), l("a", 1)}, []int{1, 0}, nil},
		{"duplicate urn form", []StockLine{l("c", 1), l("urn", 1)}, nil, ErrDuplicateLine},
		{"not a uuid", []StockLine{l("a", 1), l("bad", 1)}, nil, ErrInsufficientStock},
		{"zero bags", []StockLine{l("a", 0)}, nil, errAnyHold},
		{"negative bags", []StockLine{l("a", 1), l("b", -1)}, nil, errAnyHold},
		{"most bags a hold allows", []StockLine{l("a", MaxHoldQuantity)}, []int{0}, nil},
		{"more bags than a hold allows", []StockLine{l("a", MaxHoldQuantity+1)}, nil, errAnyHold},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, keys, err := holdOrder(tc.lines)
			switch {
			case tc.wantErr == errAnyHold:
				if err == nil {
					t.Fatalf("got %v, want an error", got)
				}
			case tc.wantErr != nil:
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("err = %v, want %v", err, tc.wantErr)
				}
			default:
				if err != nil || !reflect.DeepEqual(got, tc.want) {
					t.Fatalf("got %v, %v; want %v", got, err, tc.want)
				}
				// Every key is the canonical form Postgres accepts (#629).
				for i, k := range keys {
					if id, perr := uuid.Parse(k); perr != nil || id.String() != k {
						t.Fatalf("key %d = %q, want a canonical UUID", i, k)
					}
				}
			}
		})
	}
}

var errAnyHold = errors.New("any error")

// TestCoffeeOrder (#815): lines go by coffee, then option, so every checkout
// takes the from_price trigger's coffee locks in the same order; an option
// that doesn't exist sorts first.
func TestCoffeeOrder(t *testing.T) {
	keys := []string{"v1", "v2", "v3", "v4", "gone"}
	coffeeOf := map[string]string{"v1": "Y", "v2": "X", "v3": "Y", "v4": "X"}
	cases := []struct {
		name string
		in   []int // already in variant-id order, as holdOrder returns
		want []int
	}{
		{"empty", []int{}, []int{}},
		{"one coffee keeps option order", []int{1, 3}, []int{1, 3}},
		{"coffee first, then option", []int{0, 1, 2, 3}, []int{1, 3, 0, 2}},
		{"missing option first", []int{0, 1, 4}, []int{4, 1, 0}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := append([]int{}, tc.in...)
			coffeeOrder(got, keys, coffeeOf)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}
