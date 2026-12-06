package store

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestCoffeeSortOrderBy(t *testing.T) {
	few, many, most := 26, groupedCountSortFrom, groupedPriceSortFrom
	cases := []struct {
		sort      CoffeeSort
		matches   int
		joinHas   string
		orderWant string
	}{
		{SortNewest, most, "", "c.created_at DESC, c.id"},
		{CoffeeSort("bogus"), few, "", "c.created_at DESC, c.id"},
		{SortPriceAsc, few, "LATERAL (SELECT min(v.price_twd)", "fp.p ASC NULLS LAST, c.created_at DESC, c.id"},
		{SortPriceAsc, many, "LATERAL (SELECT min(v.price_twd)", "fp.p ASC NULLS LAST, c.created_at DESC, c.id"},
		{SortPriceAsc, most, "GROUP BY v.coffee_id", "fp.p ASC NULLS LAST, c.created_at DESC, c.id"},
		{SortPriceDesc, few, "LATERAL (SELECT min(v.price_twd)", "fp.p DESC NULLS LAST, c.created_at DESC, c.id"},
		{SortPriceDesc, most, "GROUP BY v.coffee_id", "fp.p DESC NULLS LAST, c.created_at DESC, c.id"},
		{SortMostDiscussed, few, "LATERAL (SELECT count(*) AS n FROM comments", "COALESCE(cc.n, 0) DESC, c.created_at DESC, c.id"},
		{SortMostDiscussed, many - 1, "LATERAL (SELECT count(*) AS n FROM comments", "COALESCE(cc.n, 0) DESC, c.created_at DESC, c.id"},
		{SortMostDiscussed, many, "GROUP BY cm.coffee_id", "COALESCE(cc.n, 0) DESC, c.created_at DESC, c.id"},
		{SortMostSaved, few, "LATERAL (SELECT count(*) AS n FROM saved_coffees", "COALESCE(sc.n, 0) DESC, c.created_at DESC, c.id"},
		{SortMostSaved, many, "GROUP BY sv.coffee_id", "COALESCE(sc.n, 0) DESC, c.created_at DESC, c.id"},
		{SortShopOrder, most, "", "c.shop_position, c.created_at DESC, c.id"},
	}
	for _, tc := range cases {
		t.Run(fmt.Sprintf("%s/%d", tc.sort, tc.matches), func(t *testing.T) {
			join, order := tc.sort.orderBy(tc.matches)
			if order != tc.orderWant {
				t.Errorf("order = %q, want %q", order, tc.orderWant)
			}
			if tc.joinHas == "" && join != "" {
				t.Errorf("join = %q, want none", join)
			}
			if !strings.Contains(join, tc.joinHas) {
				t.Errorf("join %q lacks %q", join, tc.joinHas)
			}
			if strings.Contains(order, "fp.") && !strings.Contains(join, buyableVariant) {
				t.Errorf("price sort must only count available, in-stock variants: %q", join)
			}
			if (strings.Contains(order, "cc.") || strings.Contains(order, "sc.")) && !strings.Contains(join, suspendedUserIDs) {
				t.Errorf("counts must leave out suspended accounts (#327): %q", join)
			}
		})
	}
}

func TestCoffeeFilterWhere(t *testing.T) {
	id, lo, year, alt := "x", int64(100), 2025, 1500
	const stock = "EXISTS (SELECT 1 FROM variants v WHERE v.coffee_id = c.id AND v.is_available AND v.stock > 0 AND v.price_twd >= 1)"
	cases := []struct {
		name     string
		f        CoffeeFilter
		want     string
		wantArgs int
	}{
		{"published only by default", CoffeeFilter{}, " WHERE " + publicCoffee + "", 0},
		{"drafts included, nothing else", CoffeeFilter{IncludeUnpublished: true}, " WHERE c.archived_at IS NULL", 0},
		{"in stock", CoffeeFilter{InStock: true}, " WHERE " + publicCoffee + " AND " + stock, 0},
		{"sold out", CoffeeFilter{SoldOut: true}, " WHERE " + publicCoffee + " AND NOT " + stock, 0},
		{"shop + sold out, drafts", CoffeeFilter{ShopID: &id, SoldOut: true, IncludeUnpublished: true}, " WHERE c.archived_at IS NULL AND c.shop_id = $1 AND NOT " + stock, 1},
		{"brew methods", CoffeeFilter{BrewMethods: []string{"FILTER", "OMNI"}}, " WHERE " + publicCoffee + " AND c.brew_method = ANY($1)", 1},
		{"harvest year", CoffeeFilter{MinHarvestYear: &year}, " WHERE " + publicCoffee + " AND c.harvest_year >= $1", 1},
		{"min altitude", CoffeeFilter{MinAltitudeM: &alt}, " WHERE " + publicCoffee + " AND COALESCE(c.altitude_max_m, c.altitude_min_m) >= $1", 1},
		{"search term covers flavour notes", CoffeeFilter{SearchTerms: []string{"茉莉花"}}, " WHERE " + publicCoffee + " AND " + fmt.Sprintf(searchCond, 1), 1},
		{"shop + in stock", CoffeeFilter{ShopID: &id, InStock: true, IncludeUnpublished: true}, " WHERE c.archived_at IS NULL AND c.shop_id = $1 AND " + stock, 1},
		{"min price keeps its own in-stock check", CoffeeFilter{MinPriceTWD: &lo, IncludeUnpublished: true},
			" WHERE c.archived_at IS NULL AND EXISTS (SELECT 1 FROM variants v WHERE v.coffee_id = c.id AND v.is_available AND v.stock > 0 AND v.price_twd >= 1 AND v.price_twd >= $1)", 1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, args := tc.f.where()
			if got != tc.want || len(args) != tc.wantArgs {
				t.Errorf("where() = %q (%d args), want %q (%d args)", got, len(args), tc.want, tc.wantArgs)
			}
		})
	}
}

// TestSearchPatterns: a search word becomes the escaped patterns for itself
// and its synonyms (#269), all passed as one array argument.
func TestSearchPatterns(t *testing.T) {
	cases := []struct {
		in   string
		want []string
	}{
		{"50%", []string{`%50\%%`}},
		{"Yirgacheffe", []string{"%Yirgacheffe%", "%Yirgachefe%", "%耶加雪菲%", "%耶加雪啡%"}},
		{"瑰夏", []string{"%瑰夏%", "%Geisha%", "%Gesha%", "%藝伎%", "%藝妓%"}},
	}
	for _, tc := range cases {
		if got := searchPatterns(tc.in); !reflect.DeepEqual(got, tc.want) {
			t.Errorf("searchPatterns(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
	_, args := CoffeeFilter{SearchTerms: []string{"耶加雪菲", "Natural"}}.where()
	if len(args) != 2 {
		t.Fatalf("two words → %d args, want 2", len(args))
	}
	if _, ok := args[0].([]string); !ok {
		t.Errorf("search arg is %T, want []string (ILIKE ANY)", args[0])
	}
}

func TestLikePattern(t *testing.T) {
	cases := []struct{ in, want string }{
		{"geisha", "%geisha%"},
		{"耶加雪菲", "%耶加雪菲%"},
		{"100%", `%100\%%`},
		{"a_b", `%a\_b%`},
		{`c:\x`, `%c:\\x%`},
		{`\%`, `%\\\%%`},
	}
	for _, tc := range cases {
		if got := LikePattern(tc.in); got != tc.want {
			t.Errorf("LikePattern(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

// TestTrigramSearchable: only words whose every alternative has a run of three
// letters or digits use the trigram index (#691); a shorter run gives pg_trgm
// nothing to look up.
func TestTrigramSearchable(t *testing.T) {
	cases := []struct {
		in   string
		want bool
	}{
		{"Quokka", true},
		{"Huila", false}, // its synonym 薇拉 is two characters
		{"2019", true},
		{"耶加雪菲", true}, // and its synonyms, all ≥ 3
		{"ab", false},
		{"水洗", false},    // two characters
		{"a-b-c", false}, // runs of one
		{"AA", false},
		{"50%", false}, // "50" then a symbol
		{"瑰夏", false},  // the word itself is short, though Geisha isn't
		{"x-ray1", true},
	}
	for _, tc := range cases {
		if got := trigramSearchable(tc.in); got != tc.want {
			t.Errorf("trigramSearchable(%q) = %v, want %v", tc.in, got, tc.want)
		}
	}
}

// TestCoffeeWhereSearchForms: a word with looked-up ids takes the indexed form
// (patterns + four id arrays), one without takes searchCond, and one holding
// the field separator matches nothing.
func TestCoffeeWhereSearchForms(t *testing.T) {
	ids := &searchIDs{{"s"}, nil, nil, nil}
	f := CoffeeFilter{SearchTerms: []string{"Quokka", "ab", "a\x1fb"}, searchIDs: []*searchIDs{ids, nil, nil}}
	got, args := f.where()
	want := " WHERE " + publicCoffee + " AND " + fmt.Sprintf(indexedSearchCond, 1, 2, 3, 4, 5) +
		" AND " + fmt.Sprintf(searchCond, 6) + " AND false"
	if got != want || len(args) != 6 {
		t.Errorf("where() = %q (%d args), want %q (6 args)", got, len(args), want)
	}
	if s, ok := args[1].([]string); !ok || len(s) != 1 || s[0] != "s" {
		t.Errorf("shop ids arg = %#v, want [s]", args[1])
	}
}
