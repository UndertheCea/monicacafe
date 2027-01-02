package graph

import (
	"context"
	"errors"
	"math"
	"reflect"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/underthecea/monicacafe/backend/graph/model"
	"github.com/underthecea/monicacafe/backend/internal/store"
)

func TestSlugify(t *testing.T) {
	cases := map[string]string{
		"Ethiopia Yirgacheffe Kochere": "ethiopia-yirgacheffe-kochere",
		"衣索比亞 耶加雪菲":                    "coffee",
		"衣索比亞 Guji G1 (Natural)":       "guji-g1-natural",
		"  --Hello__World--  ":         "hello-world",
		strings.Repeat("ab ", 40):      strings.TrimSuffix(strings.Repeat("ab-", 20), "-"),
	}
	for in, want := range cases {
		if got := slugify(in); got != want {
			t.Errorf("slugify(%q) = %q, want %q", in, got, want)
		}
		if !slugRe.MatchString(slugify(in)) {
			t.Errorf("slugify(%q) produced invalid slug", in)
		}
	}
}

func TestRandomSuffix(t *testing.T) {
	s, err := randomSuffix(6)
	if err != nil || len(s) != 6 || !slugRe.MatchString(s) {
		t.Fatalf("bad suffix %q (%v)", s, err)
	}
}

func TestPage(t *testing.T) {
	ip := func(v int) *int { return &v }
	tests := []struct {
		limit, offset *int
		l, o          int
	}{
		{nil, nil, defaultPageSize, 0},
		{ip(0), ip(-5), 1, 0},
		{ip(1000), ip(40), maxPageSize, 40},
		{ip(2), ip(4), 2, 4},
		{ip(12), ip(maxOffset), 12, maxOffset},
		{ip(12), ip(maxOffset + 1), 0, maxOffset},
		{nil, ip(9_000_000_000_000_000_000), 0, maxOffset},
	}
	for _, tc := range tests {
		l, o := page(tc.limit, tc.offset)
		if l != tc.l || o != tc.o {
			t.Errorf("page(%v,%v) = %d,%d want %d,%d", tc.limit, tc.offset, l, o, tc.l, tc.o)
		}
	}
}

func TestSimilarLimit(t *testing.T) {
	ip := func(v int) *int { return &v }
	tests := []struct {
		limit *int
		want  int
	}{
		{nil, 4},
		{ip(0), 1},
		{ip(-3), 1},
		{ip(7), 7},
		{ip(12), 12},
		{ip(50), 12},
	}
	for _, tc := range tests {
		if got := similarLimit(tc.limit); got != tc.want {
			t.Errorf("similarLimit(%v) = %d, want %d", tc.limit, got, tc.want)
		}
	}
}

func TestShopSlug(t *testing.T) {
	if s, err := normaliseShopSlug(" Mountain-Roasters "); err != nil || s != "mountain-roasters" {
		t.Fatalf("got %q %v", s, err)
	}
	for _, bad := range []string{"ab", "has space", "double--dash", "-lead", "咖啡店"} {
		if _, err := normaliseShopSlug(bad); err == nil {
			t.Errorf("expected %q to be rejected", bad)
		}
	}
}

func TestEmail(t *testing.T) {
	if e, err := normaliseEmail("  Foo@Example.COM "); err != nil || e != "foo@example.com" {
		t.Fatalf("got %q %v", e, err)
	}
	for _, bad := range []string{"", "nope", "Name <a@b.com>", "a@"} {
		if _, err := normaliseEmail(bad); err == nil {
			t.Errorf("expected %q to be rejected", bad)
		}
	}
}

func TestEmailNFKC(t *testing.T) {
	tests := []struct{ in, want string }{
		{"ｊｏｈｎ@example.com", "john@example.com"},
		{"john＠example.com", "john@example.com"},
		{"john@ｅｘａｍｐｌｅ.ｃｏｍ", "john@example.com"},
		{"  ＪＯＨＮ@Example.COM  ", "john@example.com"},
		{"john@example.com", "john@example.com"},
		// Format characters copied along with the address are dropped (#878).
		{"john@example.com\u200b", "john@example.com"},
		{"\u200ejohn@example.com", "john@example.com"},
		{"jo\u2060hn@exam\ufeffple.com", "john@example.com"},
	}
	for _, tc := range tests {
		got, err := normaliseEmail(tc.in)
		if err != nil || got != tc.want {
			t.Errorf("normaliseEmail(%q) = %q, %v; want %q", tc.in, got, err, tc.want)
		}
		if got, err := normaliseNewEmail(tc.in); err != nil || got != tc.want {
			t.Errorf("normaliseNewEmail(%q) = %q, %v; want %q", tc.in, got, err, tc.want)
		}
	}
}

func TestNewEmail(t *testing.T) {
	tests := []struct {
		in string
		ok bool
	}{
		{"user+tag@x.com", true},
		{"a@b.co", true},
		{"a@sub.x.com.tw", true},
		{" Foo@Example.COM ", true},
		{"a@b", false},
		{"a@localhost", false},
		{"a@[1.2.3.4]", false},
		{"a@1.2.3.4", false},
		{"a@-x.com", false},
		{"a@x-.com", false},
		{"a@x..com", false},
		{"ａ@x.com", true}, // folds to a@x.com (#731)
		{"é@x.com", false},
		{strings.Repeat("a", 65) + "@x.com", false},
		{strings.Repeat("a", 64) + "@x.com", true},
	}
	for _, tt := range tests {
		_, err := normaliseNewEmail(tt.in)
		if (err == nil) != tt.ok {
			t.Errorf("normaliseNewEmail(%q) err = %v, want ok %v", tt.in, err, tt.ok)
		}
	}
}

func TestCleanFlavorNotes(t *testing.T) {
	got, err := cleanFlavorNotes([]string{" Jasmine ", "jasmine", "", "柑橘"})
	if err != nil || len(got) != 2 || got[0] != "Jasmine" || got[1] != "柑橘" {
		t.Fatalf("got %v %v", got, err)
	}
	if got, _ := cleanFlavorNotes(nil); got != nil {
		t.Fatal("nil must stay nil (means unchanged)")
	}
	many := make([]string, maxFlavorNotes+1)
	for i := range many {
		many[i] = strings.Repeat("x", i+1)
	}
	if _, err := cleanFlavorNotes(many); err == nil {
		t.Fatal("too many notes accepted")
	}
	if _, err := cleanFlavorNotes([]string{strings.Repeat("香", maxFlavorNoteLen+1)}); err == nil {
		t.Fatal("over-long note accepted")
	}
	for _, sep := range []string{"\u2028", "\u2029"} {
		if _, err := cleanFlavorNotes([]string{"茉莉" + sep + "花"}); err == nil {
			t.Fatalf("note with %U accepted (#1089)", []rune(sep)[0])
		}
	}
}

// Notes are stored composed, so a decomposed copy of a note is the same note (#1026).
func TestCleanFlavorNotesNFC(t *testing.T) {
	cases := []struct {
		in   []string
		want []string
	}{
		{[]string{"Cafe\u0301", "Caf\u00e9"}, []string{"Caf\u00e9"}},
		{[]string{" Pin\u0303a "}, []string{"Pi\u00f1a"}},
		{[]string{"莓果（熟）"}, []string{"莓果（熟）"}},
	}
	for _, c := range cases {
		got, err := cleanFlavorNotes(c.in)
		if err != nil || strings.Join(got, "|") != strings.Join(c.want, "|") {
			t.Errorf("cleanFlavorNotes(%q) = %q, %v; want %q", c.in, got, err, c.want)
		}
	}
}

// A note holding a separator the dashboard splits on is refused (#666).
func TestCleanFlavorNotesSeparators(t *testing.T) {
	for _, tt := range []struct {
		note string
		ok   bool
	}{
		{"milk chocolate", true},
		{"黑糖．焦糖", true},
		{"milk, dark", false},
		{"莓果，柑橘", false},
		{"莓果、柑橘", false},
		{"\u200d", false},       // only a joiner (#781)
		{"\u0301\u20dd", false}, // only combining marks
		{"cafe\u0301", true},
	} {
		_, err := cleanFlavorNotes([]string{tt.note})
		if (err == nil) != tt.ok {
			t.Errorf("cleanFlavorNotes(%q) err = %v, want ok %v", tt.note, err, tt.ok)
		}
	}
}

func TestRequireFlavorNotes(t *testing.T) {
	for _, tc := range []struct {
		name  string
		in    []string
		given bool
		want  int  // notes kept
		bad   bool // BAD_USER_INPUT on flavorNotes
	}{
		{"update leaves notes alone", nil, false, 0, false},
		{"one note", []string{"Jasmine"}, true, 1, false},
		{"trimmed and de-duplicated", []string{" 柑橘 ", "柑橘", "Peach"}, true, 2, false},
		{"missing on create", nil, true, 0, true},
		{"empty list", []string{}, true, 0, true},
		{"blank after trimming", []string{"  ", ""}, true, 0, true},
		{"too long still rejected", []string{strings.Repeat("x", maxFlavorNoteLen+1)}, true, 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := requireFlavorNotes(tc.in, tc.given)
			if tc.bad {
				var ae *apiError
				if !errors.As(err, &ae) || ae.code != CodeBadInput || ae.field != "flavorNotes" {
					t.Fatalf("want BAD_USER_INPUT on flavorNotes, got %v", err)
				}
				return
			}
			if err != nil || len(got) != tc.want {
				t.Fatalf("got %v %v, want %d notes", got, err, tc.want)
			}
		})
	}
}

func TestValidateVariants(t *testing.T) {
	ok := []*model.VariantInput{
		{Grind: model.GrindOptionWholeBean, WeightG: 200, PriceTwd: 450, Stock: 3},
		{Grind: model.GrindOptionEspresso, WeightG: 200, PriceTwd: 450, Stock: 0},
	}
	if out, err := validateVariants(ok); err != nil || len(out) != 2 {
		t.Fatalf("valid variants rejected: %v", err)
	}
	bad := [][]*model.VariantInput{
		nil,
		{{Grind: model.GrindOptionWholeBean, WeightG: 0, PriceTwd: 1, Stock: 1}},
		{{Grind: model.GrindOptionWholeBean, WeightG: 100, PriceTwd: -1, Stock: 1}},
		{{Grind: model.GrindOptionWholeBean, WeightG: 100, PriceTwd: 0, Stock: 1}},
		{{Grind: model.GrindOptionWholeBean, WeightG: 100, PriceTwd: 1, Stock: -1}},
		{{Grind: "BOGUS", WeightG: 100, PriceTwd: 1, Stock: 1}},
		{ok[0], ok[0]},
	}
	for i, vs := range bad {
		if _, err := validateVariants(vs); err == nil {
			t.Errorf("case %d: invalid variants accepted", i)
		}
	}
}

func TestStoreFilter(t *testing.T) {
	bad := "not-a-uuid"
	if _, err := storeFilter(&model.CoffeeFilter{OriginCountryID: &bad}); err == nil {
		t.Fatal("malformed ID accepted")
	}
	// Several malformed ids: the same field every time, in a fixed order (#458).
	for _, tc := range []struct {
		in   model.CoffeeFilter
		want string
	}{
		{model.CoffeeFilter{OriginCountryID: &bad, VarietyID: &bad, ProcessingMethodID: &bad}, "originCountryId"},
		{model.CoffeeFilter{VarietyID: &bad, ProcessingMethodID: &bad}, "varietyId"},
		{model.CoffeeFilter{ProcessingMethodID: &bad}, "processingMethodId"},
	} {
		for range 50 {
			_, err := storeFilter(&tc.in)
			if ae, ok := err.(*apiError); !ok || ae.field != tc.want {
				t.Fatalf("storeFilter(%+v) = %v, want field %q", tc.in, err, tc.want)
			}
		}
	}
	blank := "   "
	f, err := storeFilter(&model.CoffeeFilter{FlavorNote: &blank})
	if err != nil || f.FlavorNote != nil || f.IncludeUnpublished {
		t.Fatalf("unexpected filter %+v %v", f, err)
	}
	for _, tc := range []struct {
		name             string
		in               *bool
		inStock, soldOut bool
	}{
		{"null: everything", nil, false, false},
		{"false: only sold out", boolPtr(false), false, true},
		{"true: only in stock", boolPtr(true), true, false},
	} {
		f, err := storeFilter(&model.CoffeeFilter{InStock: tc.in})
		if err != nil || f.InStock != tc.inStock || f.SoldOut != tc.soldOut {
			t.Errorf("inStock %s: got InStock=%v SoldOut=%v, %v", tc.name, f.InStock, f.SoldOut, err)
		}
	}
	for _, tc := range []struct {
		year int
		ok   bool
	}{{1999, false}, {2000, true}, {2025, true}, {2100, true}, {2101, false}, {25, false}} {
		y := tc.year
		f, err := storeFilter(&model.CoffeeFilter{MinHarvestYear: &y})
		if !tc.ok {
			if ae, ok := err.(*apiError); !ok || ae.field != "minHarvestYear" {
				t.Errorf("minHarvestYear %d: got %v, want a bad-input error", y, err)
			}
			continue
		}
		if err != nil || f.MinHarvestYear == nil || *f.MinHarvestYear != y {
			t.Errorf("minHarvestYear %d: got %+v, %v", y, f.MinHarvestYear, err)
		}
	}
	ip := func(v int) *int { return &v }
	for _, tc := range []struct {
		name      string
		in        model.CoffeeFilter
		wantField string // "" = valid
	}{
		{"altitude 0", model.CoffeeFilter{MinAltitudeM: ip(0)}, ""},
		{"altitude 1500", model.CoffeeFilter{MinAltitudeM: ip(1500)}, ""},
		{"altitude 6000", model.CoffeeFilter{MinAltitudeM: ip(6000)}, ""},
		{"altitude -1", model.CoffeeFilter{MinAltitudeM: ip(-1)}, "minAltitudeM"},
		{"altitude 6001", model.CoffeeFilter{MinAltitudeM: ip(6001)}, "minAltitudeM"},
	} {
		f, err := storeFilter(&tc.in)
		if tc.wantField != "" {
			if ae, ok := err.(*apiError); !ok || ae.field != tc.wantField {
				t.Errorf("%s: got %v, want a bad-input error on %s", tc.name, err, tc.wantField)
			}
			continue
		}
		if err != nil {
			t.Errorf("%s: %v", tc.name, err)
			continue
		}
		same := func(a, b *int) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }
		if !same(f.MinAltitudeM, tc.in.MinAltitudeM) {
			t.Errorf("%s: got altitude %v", tc.name, f.MinAltitudeM)
		}
	}
}

func TestSearchTerms(t *testing.T) {
	cases := []struct {
		in      string
		want    []string
		wantErr bool
	}{
		{"", nil, false},
		{"   ", nil, false},
		{"geisha", []string{"geisha"}, false},
		{"  耶加雪菲   Geisha\t淺焙 ", []string{"耶加雪菲", "Geisha", "淺焙"}, false},
		{"Geisha geisha GEISHA", []string{"Geisha"}, false},
		{"100% a_b", []string{"100%", "a_b"}, false},
		{"a b c d e f g h", []string{"a", "b", "c", "d", "e", "f", "g", "h"}, false},
		{"a b c d e f g h i", nil, true},
		{strings.Repeat("咖", 100), []string{strings.Repeat("咖", 100)}, false},
		{strings.Repeat("咖", 101), nil, true},
		// NFKC (#521): full-width Latin from a zh-TW IME, a combining accent, an ideographic space.
		// Words stay as typed, composed; the store also tries their NFKC fold (#1082).
		{"Ｇｕｊｉ", []string{"Ｇｕｊｉ"}, false},
		{"Ｇｕｊｉ guji", []string{"Ｇｕｊｉ"}, false},
		{"92℃ 藝伎Ⅱ", []string{"92℃", "藝伎Ⅱ"}, false},
		{"Narin\u0303o", []string{"Nariño"}, false},
		{"\u3000Costa\u3000Rica\u3000", []string{"Costa", "Rica"}, false},
		{"耶加雪菲　淺焙", []string{"耶加雪菲", "淺焙"}, false},
		// #1018: format characters stored text refuses are dropped; the ZWJ stays.
		{"\u200bGuji", []string{"Guji"}, false},
		{"Guji\u200e", []string{"Guji"}, false},
		{"\u00adGuji \u2066Yirga\u2069", []string{"Guji", "Yirga"}, false},
		{"\ufeff", nil, false},
		{"\u200b \u200b", nil, false},
		{"Gu\u200bji", []string{"Guji"}, false},
		{"👩\u200d🌾", []string{"👩\u200d🌾"}, false},
	}
	for _, tc := range cases {
		got, err := searchTerms(tc.in)
		if (err != nil) != tc.wantErr {
			t.Errorf("searchTerms(%q) error %v, wantErr %v", tc.in, err, tc.wantErr)
			continue
		}
		if !tc.wantErr && !reflect.DeepEqual(got, tc.want) {
			t.Errorf("searchTerms(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
	f, err := storeFilter(&model.CoffeeFilter{Search: strPtr(" a  b ")})
	if err != nil || !reflect.DeepEqual(f.SearchTerms, []string{"a", "b"}) {
		t.Errorf("storeFilter search: %+v %v", f.SearchTerms, err)
	}
	// The coffee search keeps a multi-word synonym together (#354).
	f, err = storeFilter(&model.CoffeeFilter{Search: strPtr("Costa Rica  淺焙")})
	if err != nil || !reflect.DeepEqual(f.SearchTerms, []string{"Costa Rica", "淺焙"}) {
		t.Errorf("storeFilter phrase: %+v %v", f.SearchTerms, err)
	}
}

// TestSearchTermsQuery: the searchTerms query (#274) returns each word with
// its synonyms, validated like the coffee search.
func TestSearchTermsQuery(t *testing.T) {
	r := &queryResolver{&Resolver{}}
	cases := []struct {
		q       string
		want    [][]string
		wantErr bool
	}{
		{"  ", [][]string{}, false},
		{"ristretto", [][]string{{"ristretto"}}, false},
		{"瑰夏 bourbon", [][]string{{"瑰夏", "Geisha", "Gesha", "藝伎", "藝妓"}, {"bourbon", "波旁"}}, false},
		{"costa rica 瑰夏", [][]string{{"costa rica", "哥斯大黎加", "哥斯達黎加"}, {"瑰夏", "Geisha", "Gesha", "藝伎", "藝妓"}}, false},
		// Spellings the store also tries come after the alternatives (#1086).
		{"92℃", [][]string{{"92°C", "92℃"}}, false},
		{"黑糖(焦香)", [][]string{{"黑糖(焦香)", "黑糖（焦香）"}}, false},
		{"黑糖（焦香）", [][]string{{"黑糖(焦香)", "黑糖（焦香）"}}, false},
		{"Ｇｕｊｉ", [][]string{{"Guji", "古吉", "Ｇｕｊｉ"}}, false},
		{"a b c d e f g h i", nil, true},
	}
	for _, tc := range cases {
		got, err := r.SearchTerms(context.Background(), tc.q)
		if (err != nil) != tc.wantErr {
			t.Errorf("SearchTerms(%q) error %v, wantErr %v", tc.q, err, tc.wantErr)
			continue
		}
		if !tc.wantErr && !reflect.DeepEqual(got, tc.want) {
			t.Errorf("SearchTerms(%q) = %q, want %q", tc.q, got, tc.want)
		}
	}
}

func TestStoreSort(t *testing.T) {
	s := func(v model.CoffeeSort) *model.CoffeeSort { return &v }
	tests := []struct {
		in      *model.CoffeeSort
		want    store.CoffeeSort
		wantErr bool
	}{
		{nil, store.SortNewest, false},
		{s(model.CoffeeSortNewest), store.SortNewest, false},
		{s(model.CoffeeSortPriceAsc), store.SortPriceAsc, false},
		{s(model.CoffeeSortPriceDesc), store.SortPriceDesc, false},
		{s(model.CoffeeSortMostDiscussed), store.SortMostDiscussed, false},
		{s(model.CoffeeSortMostSaved), store.SortMostSaved, false},
		{s(model.CoffeeSortShopOrder), store.SortShopOrder, false},
		{s("CHEAPEST"), store.SortNewest, true},
	}
	for _, tc := range tests {
		got, err := storeSort(tc.in)
		if got != tc.want || (err != nil) != tc.wantErr {
			t.Errorf("storeSort(%v) = %q, %v; want %q, err=%v", tc.in, got, err, tc.want, tc.wantErr)
		}
	}
}

func TestCheckLineup(t *testing.T) {
	have := []string{"a", "b", "c"}
	tests := []struct {
		name string
		want []string
		ok   bool
	}{
		{"same order", []string{"a", "b", "c"}, true},
		{"reordered", []string{"c", "a", "b"}, true},
		{"missing one", []string{"a", "b"}, false},
		{"extra one", []string{"a", "b", "c", "d"}, false},
		{"foreign id", []string{"a", "b", "x"}, false},
		{"duplicate", []string{"a", "a", "b"}, false},
		{"empty", []string{}, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := checkLineup(have, tc.want)
			if (err == nil) != tc.ok {
				t.Fatalf("checkLineup(%v) = %v, want ok=%v", tc.want, err, tc.ok)
			}
			var ae *apiError
			if err != nil && (!errors.As(err, &ae) || ae.code != CodeBadInput || ae.field != "coffeeIds") {
				t.Errorf("err = %#v, want BAD_USER_INPUT on coffeeIds", err)
			}
		})
	}
	if err := checkLineup(nil, []string{}); err != nil {
		t.Errorf("empty shop, empty list: %v", err)
	}
}

func TestStoreShopSort(t *testing.T) {
	s := func(v model.ShopSort) *model.ShopSort { return &v }
	tests := []struct {
		in      *model.ShopSort
		want    store.ShopSort
		wantErr bool
	}{
		{nil, store.ShopSortNewest, false},
		{s(model.ShopSortNewest), store.ShopSortNewest, false},
		{s(model.ShopSortName), store.ShopSortName, false},
		{s(model.ShopSortMostCoffees), store.ShopSortMostCoffees, false},
		{s(model.ShopSortMostFollowed), store.ShopSortMostFollowed, false},
		{s("BIGGEST"), store.ShopSortNewest, true},
	}
	for _, tc := range tests {
		got, err := storeShopSort(tc.in)
		if got != tc.want || (err != nil) != tc.wantErr {
			t.Errorf("storeShopSort(%v) = %q, %v; want %q, err=%v", tc.in, got, err, tc.want, tc.wantErr)
		}
	}
}

func TestToShopPin(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	tests := []struct {
		name     string
		lat, lng *float64
		wantPin  bool
	}{
		{"taipei", f(25.033), f(121.565), true},
		{"origin is valid", f(0), f(0), true},
		{"no coords", nil, nil, false},
		{"lat only", f(25.0), nil, false},
		{"lng only", nil, f(121.5), false},
		{"lat out of range", f(95), f(121.5), false},
		{"lng out of range", f(25), f(-181), false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := toShopPin(&store.ShopPin{ID: "id", Slug: "s", Name: "n", City: "台北市", Lat: tc.lat, Lng: tc.lng})
			if got.ID != "id" || got.Slug != "s" || got.Name != "n" || got.City != "台北市" {
				t.Fatalf("identity fields not copied: %+v", got)
			}
			hasPin := got.Lat != nil && got.Lng != nil
			if hasPin != tc.wantPin {
				t.Fatalf("pin = %v, want %v", hasPin, tc.wantPin)
			}
			if !hasPin && (got.Lat != nil || got.Lng != nil) {
				t.Fatalf("half a coordinate leaked: %+v", got)
			}
		})
	}
}

func TestValidateVariantUpdate(t *testing.T) {
	ip := func(v int) *int { return &v }
	bp := func(v bool) *bool { return &v }
	cases := []struct {
		name      string
		in        model.UpdateVariantInput
		wantErr   bool
		wantPrice *int64
		wantStock *int
		wantAvail *bool
		wantExp   *int
	}{
		{name: "empty", in: model.UpdateVariantInput{}, wantErr: true},
		{name: "expected stock with stock", in: model.UpdateVariantInput{Stock: ip(5), ExpectedStock: ip(7)}, wantStock: ip(5), wantExp: ip(7)},
		{name: "expected stock alone", in: model.UpdateVariantInput{ExpectedStock: ip(7)}, wantErr: true},
		{name: "expected stock with price only", in: model.UpdateVariantInput{PriceTwd: ip(500), ExpectedStock: ip(7)}, wantErr: true},
		{name: "negative expected stock", in: model.UpdateVariantInput{Stock: ip(5), ExpectedStock: ip(-1)}, wantErr: true},
		{name: "price only", in: model.UpdateVariantInput{PriceTwd: ip(520)}, wantPrice: ptr64(520)},
		{name: "free coffee refused (#292 2a, #358)", in: model.UpdateVariantInput{PriceTwd: ip(0)}, wantErr: true},
		{name: "NT$1 is the minimum", in: model.UpdateVariantInput{PriceTwd: ip(1)}, wantPrice: ptr64(1)},
		{name: "negative price", in: model.UpdateVariantInput{PriceTwd: ip(-1)}, wantErr: true},
		{name: "price too high", in: model.UpdateVariantInput{PriceTwd: ip(maxPriceTWD + 1)}, wantErr: true},
		{name: "stock zero", in: model.UpdateVariantInput{Stock: ip(0)}, wantStock: ip(0)},
		{name: "negative stock", in: model.UpdateVariantInput{Stock: ip(-3)}, wantErr: true},
		{name: "stock too high", in: model.UpdateVariantInput{Stock: ip(maxStock + 1)}, wantErr: true},
		{name: "availability only", in: model.UpdateVariantInput{IsAvailable: bp(false)}, wantAvail: bp(false)},
		{
			name:      "all fields",
			in:        model.UpdateVariantInput{PriceTwd: ip(380), Stock: ip(12), IsAvailable: bp(true)},
			wantPrice: ptr64(380), wantStock: ip(12), wantAvail: bp(true),
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := validateVariantUpdate(tc.in)
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if tc.wantErr {
				return
			}
			if !eqp(got.PriceTWD, tc.wantPrice) || !eqp(got.Stock, tc.wantStock) || !eqp(got.IsAvailable, tc.wantAvail) || !eqp(got.ExpectedStock, tc.wantExp) {
				t.Errorf("got %+v", got)
			}
		})
	}
}

func TestValidateVariant(t *testing.T) {
	cases := []struct {
		name      string
		in        *model.VariantInput
		wantField string // own field name; "" = no error
	}{
		{"nil", nil, "grind"},
		{"ok", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: 250, PriceTwd: 600, Stock: 5}, ""},
		{"max weight", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: maxWeightG, PriceTwd: 1, Stock: 0}, ""},
		{"weight over max", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: maxWeightG + 1, PriceTwd: 1, Stock: 0}, "weightG"},
		{"bad grind", &model.VariantInput{Grind: "POWDER", WeightG: 100, PriceTwd: 1, Stock: 0}, "grind"},
		{"bad price", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: 100, PriceTwd: -5, Stock: 0}, "priceTwd"},
		{"price over max", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: 100, PriceTwd: maxPriceTWD + 1, Stock: 0}, "priceTwd"},
		{"negative stock", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: 100, PriceTwd: 1, Stock: -1}, "stock"},
		{"stock over max", &model.VariantInput{Grind: model.GrindOptionFine, WeightG: 100, PriceTwd: 1, Stock: maxStock + 1}, "stock"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			// addVariant names the field itself (#801); createCoffee's list calls every one "variants".
			for _, f := range []struct {
				name  string
				field func(string) string
				want  string
			}{{"own", ownField, tc.wantField}, {"list", variantsField, "variants"}} {
				p, err := validateVariant(tc.in, f.field)
				if tc.wantField == "" {
					if err != nil {
						t.Fatalf("%s: unexpected err %v", f.name, err)
					}
					if p.Grind != string(tc.in.Grind) || p.PriceTWD != int64(tc.in.PriceTwd) {
						t.Errorf("params not copied: %+v", p)
					}
					continue
				}
				var ae *apiError
				if !errors.As(err, &ae) || ae.code != CodeBadInput || ae.field != f.want {
					t.Fatalf("%s: err = %#v, want BAD_USER_INPUT field %q", f.name, err, f.want)
				}
			}
		})
	}
}

func TestValidateVariantUpdateFields(t *testing.T) {
	bad, ok := -1, 5
	cases := []struct {
		name string
		in   model.UpdateVariantInput
		want string
	}{
		{"price", model.UpdateVariantInput{PriceTwd: &bad}, "priceTwd"},
		{"stock", model.UpdateVariantInput{Stock: &bad}, "stock"},
		{"expected stock", model.UpdateVariantInput{Stock: &ok, ExpectedStock: &bad}, "expectedStock"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := validateVariantUpdate(tc.in)
			var ae *apiError
			if !errors.As(err, &ae) || ae.field != tc.want {
				t.Fatalf("err = %#v, want field %q", err, tc.want)
			}
		})
	}
}

func ptr64(v int64) *int64 { return &v }

func eqp[T comparable](a, b *T) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func TestValidatePasswordChange(t *testing.T) {
	cases := []struct {
		name, current, next, wantField string
	}{
		{"ok", "old-password-1", "new-password-2", ""},
		{"missing current", "", "new-password-2", "currentPassword"},
		{"too short", "old-password-1", "short", "newPassword"},
		{"too long", "old-password-1", strings.Repeat("x", 73), "newPassword"},
		{"unchanged", "same-password", "same-password", "newPassword"},
	}
	for _, c := range cases {
		err := validatePasswordChange(c.current, c.next)
		var field string
		if ae, ok := err.(*apiError); ok {
			field = ae.field
		} else if err != nil {
			t.Fatalf("%s: unexpected error type %T", c.name, err)
		}
		if field != c.wantField {
			t.Errorf("%s: field = %q, want %q (err %v)", c.name, field, c.wantField, err)
		}
	}
}
func boolPtr(v bool) *bool { return &v }

func TestCopyName(t *testing.T) {
	long := strings.Repeat("咖", 120)
	tests := []struct {
		name, in, suffix, want string
	}{
		{"short", "Kenya AA", " (copy)", "Kenya AA (copy)"},
		{"chinese suffix", "肯亞", "（複本）", "肯亞（複本）"},
		{"trimmed to fit", long, " (copy)", strings.Repeat("咖", 113) + " (copy)"},
		{"trailing space dropped after trim", strings.Repeat("a", 112) + " bcd", " (copy)", strings.Repeat("a", 112) + " (copy)"},
		{"exactly fits", strings.Repeat("b", 113), " (copy)", strings.Repeat("b", 113) + " (copy)"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := copyName(tt.in, tt.suffix)
			if got != tt.want {
				t.Fatalf("copyName = %q, want %q", got, tt.want)
			}
			if n := utf8.RuneCountInString(got); n > maxCoffeeName {
				t.Fatalf("%d runes > %d", n, maxCoffeeName)
			}
		})
	}
}
func strPtr(v string) *string { return &v }

func TestValidateAltitude(t *testing.T) {
	n := func(v int) *int { return &v }
	for _, tt := range []struct {
		name     string
		min, max *int
		field    string // "" = valid
	}{
		{"not given", nil, nil, ""},
		{"single height", n(1900), nil, ""},
		{"range", n(1800), n(2100), ""},
		{"equal ends", n(2000), n(2000), ""},
		{"sea level", n(0), nil, ""},
		{"top of the range", n(6000), n(6000), ""},
		{"max without min", nil, n(2000), "altitudeMinM"},
		{"negative min", n(-1), nil, "altitudeMinM"},
		{"min too high", n(6001), nil, "altitudeMinM"},
		{"max too high", n(1000), n(6001), "altitudeMaxM"},
		{"max below min", n(2000), n(1800), "altitudeMaxM"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			err := validateAltitude(tt.min, tt.max)
			if tt.field == "" {
				if err != nil {
					t.Fatalf("rejected: %v", err)
				}
				return
			}
			ae, ok := err.(*apiError)
			if !ok || ae.field != tt.field {
				t.Fatalf("got %v, want a bad-input error on %s", err, tt.field)
			}
		})
	}
}

func TestCleanProvenance(t *testing.T) {
	s := func(v string) *string { return &v }
	for _, tt := range []struct {
		name               string
		producer, region   *string
		wantP, wantR, fail string
	}{
		{"nil", nil, nil, "", "", ""},
		{"trimmed", s("  Finca El Injerto "), s(" Huehuetenango\n"), "Finca El Injerto", "Huehuetenango", ""},
		{"blank", s("   "), s(""), "", "", ""},
		{"100 runes", s(strings.Repeat("咖", 100)), nil, strings.Repeat("咖", 100), "", ""},
		{"producer too long", s(strings.Repeat("a", 101)), nil, "", "", "producer"},
		{"region too long", nil, s(strings.Repeat("區", 101)), "", "", "region"},
		{"producer only a joiner", s("\u200d"), nil, "", "", "producer"},
		{"region only a combining mark", nil, s(" \u0301 "), "", "", "region"},
		{"accented producer", s("Jose\u0301"), nil, "Jos\u00e9", "", ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			p, r, err := cleanProvenance(tt.producer, tt.region)
			if tt.fail != "" {
				if ae, ok := err.(*apiError); !ok || ae.field != tt.fail {
					t.Fatalf("got %v, want a bad-input error on %s", err, tt.fail)
				}
				return
			}
			if err != nil || p != tt.wantP || r != tt.wantR {
				t.Fatalf("got (%q, %q, %v), want (%q, %q)", p, r, err, tt.wantP, tt.wantR)
			}
		})
	}
}

func TestRequireCoffeeEssentials(t *testing.T) {
	v, alt, blank := "variety-id", 1500, " "
	for _, tt := range []struct {
		name             string
		variety          *string
		producer, region string
		altitude         *int
		field            string // "" = ok
	}{
		{"all given", &v, "Kochere", "Gedeo", &alt, ""},
		{"no variety", nil, "Kochere", "Gedeo", &alt, "varietyId"},
		{"blank variety", &blank, "Kochere", "Gedeo", &alt, "varietyId"},
		{"no producer", &v, "", "Gedeo", &alt, "producer"},
		{"no region", &v, "Kochere", "", &alt, "region"},
		{"no altitude", &v, "Kochere", "Gedeo", nil, "altitudeMinM"},
		{"nothing: variety first", nil, "", "", nil, "varietyId"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			err := requireCoffeeEssentials(tt.variety, tt.producer, tt.region, tt.altitude)
			if tt.field == "" {
				if err != nil {
					t.Fatalf("got %v, want ok", err)
				}
				return
			}
			if ae, ok := err.(*apiError); !ok || ae.field != tt.field {
				t.Fatalf("got %v, want a bad-input error on %s", err, tt.field)
			}
		})
	}
}

func TestRoastLevelParam(t *testing.T) {
	r := func(v string) *model.RoastLevel { x := model.RoastLevel(v); return &x }
	for _, tt := range []struct {
		name string
		in   *model.RoastLevel
		want string // "nil" = not given
		fail bool
	}{
		{"not given", nil, "nil", false},
		{"extra light", r("EXTRA_LIGHT"), "EXTRA_LIGHT", false},
		{"light", r("LIGHT"), "LIGHT", false},
		{"dark", r("DARK"), "DARK", false},
		{"lower case", r("light"), "", true},
		{"unknown", r("BLONDE"), "", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			got, err := roastLevelParam(tt.in)
			if tt.fail {
				if ae, ok := err.(*apiError); !ok || ae.field != "roastLevel" {
					t.Fatalf("got %v, want a bad-input error on roastLevel", err)
				}
				return
			}
			s := "nil"
			if got != nil {
				s = *got
			}
			if err != nil || s != tt.want {
				t.Fatalf("got (%s, %v), want %s", s, err, tt.want)
			}
			if back := toRoastLevel(got); (back == nil) != (tt.in == nil) || (back != nil && *back != *tt.in) {
				t.Fatalf("round trip: got %v, want %v", back, tt.in)
			}
		})
	}
}

func TestBrewMethodParam(t *testing.T) {
	m := func(v string) *model.BrewMethod { b := model.BrewMethod(v); return &b }
	for _, tt := range []struct {
		name string
		in   *model.BrewMethod
		want string // "nil" = not given
		fail bool
	}{
		{"not given", nil, "nil", false},
		{"filter", m("FILTER"), "FILTER", false},
		{"espresso", m("ESPRESSO"), "ESPRESSO", false},
		{"omni", m("OMNI"), "OMNI", false},
		{"lower case", m("filter"), "", true},
		{"unknown", m("COLD_BREW"), "", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			got, err := brewMethodParam(tt.in)
			if tt.fail {
				if ae, ok := err.(*apiError); !ok || ae.field != "brewMethod" {
					t.Fatalf("got %v, want a bad-input error on brewMethod", err)
				}
				return
			}
			s := "nil"
			if got != nil {
				s = *got
			}
			if err != nil || s != tt.want {
				t.Fatalf("got (%s, %v), want %s", s, err, tt.want)
			}
			// And back: the stored value maps to the same enum.
			if back := toBrewMethod(got); (back == nil) != (tt.in == nil) || (back != nil && *back != *tt.in) {
				t.Fatalf("round trip: got %v, want %v", back, tt.in)
			}
		})
	}
	bad := "COLD_BREW"
	if toBrewMethod(&bad) != nil {
		t.Fatal("an unknown stored value should read as not given")
	}
}

func TestBrewMethodsMatching(t *testing.T) {
	for _, tt := range []struct {
		in   model.BrewMethod
		want []string
	}{
		{model.BrewMethodFilter, []string{"FILTER", "OMNI"}},
		{model.BrewMethodEspresso, []string{"ESPRESSO", "OMNI"}},
		{model.BrewMethodOmni, []string{"OMNI"}},
	} {
		if got := brewMethodsMatching(tt.in); !reflect.DeepEqual(got, tt.want) {
			t.Errorf("brewMethodsMatching(%s) = %v, want %v", tt.in, got, tt.want)
		}
		f, err := storeFilter(&model.CoffeeFilter{BrewMethod: &tt.in})
		if err != nil || !reflect.DeepEqual(f.BrewMethods, tt.want) {
			t.Errorf("storeFilter brewMethod %s: %v %v", tt.in, f.BrewMethods, err)
		}
	}
	bad := model.BrewMethod("COLD_BREW")
	if _, err := storeFilter(&model.CoffeeFilter{BrewMethod: &bad}); err == nil {
		t.Error("unknown brew method accepted")
	}
	if f, _ := storeFilter(&model.CoffeeFilter{}); f.BrewMethods != nil {
		t.Errorf("no brew method should mean no filter, got %v", f.BrewMethods)
	}
}

func TestValidateHarvestYear(t *testing.T) {
	y := func(v int) *int { return &v }
	// 2026-12-31 16:30 UTC is already 2027-01-01 in Taipei.
	newYearsEve := time.Date(2026, 12, 31, 16, 30, 0, 0, time.UTC)
	midYear := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	for _, tt := range []struct {
		name string
		in   *int
		now  time.Time
		ok   bool
	}{
		{"not given", nil, midYear, true},
		{"earliest", y(2000), midYear, true},
		{"this year", y(2026), midYear, true},
		{"next year", y(2027), midYear, false},
		{"next year once Taipei is in it", y(2027), newYearsEve, true},
		{"too old", y(1999), midYear, false},
		{"two digits", y(25), midYear, false},
		{"negative", y(-2025), midYear, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			err := validateHarvestYear("harvestYear", tt.in, tt.now)
			if tt.ok {
				if err != nil {
					t.Fatalf("got %v, want ok", err)
				}
				return
			}
			if ae, ok := err.(*apiError); !ok || ae.field != "harvestYear" {
				t.Fatalf("got %v, want a bad-input error on harvestYear", err)
			}
		})
	}
}

func TestCleanText(t *testing.T) {
	cases := []struct {
		name      string
		in        string
		multiline bool
		want      string
		wantErr   bool
	}{
		{"plain", "  Moni  ", false, "Moni", false},
		{"cjk", "衣索比亞", false, "衣索比亞", false},
		{"NUL", "a\x00b", false, "", true},
		{"NUL multiline", "a\x00b", true, "", true},
		{"RTL override", "abc\u202edef", false, "", true},
		{"zero-width space", "a\u200bb", false, "", true},
		{"BOM", "\ufeffabc", false, "", true},
		{"tab", "a\tb", true, "", true},
		{"escape", "a\x1bb", true, "", true},
		{"ZWJ emoji", "👩\u200d👩\u200d👧", false, "👩\u200d👩\u200d👧", false},
		{"variation selector", "❤\ufe0f", false, "❤\ufe0f", false},
		{"newline single-line", "a\nb", false, "", true},
		{"newline multiline", "a\nb", true, "a\nb", false},
		{"CRLF normalised", "a\r\nb", true, "a\nb", false},
		{"lone CR", "a\rb", true, "", true},
		{"line separator single-line (#1089)", "Kenya\u2028AA", false, "", true},
		{"paragraph separator single-line (#1089)", "Kenya\u2029AA", false, "", true},
		{"line separator multiline (#1089)", "a\u2028b", true, "a\nb", false},
		{"paragraph separator multiline (#1089)", "a\u2029b", true, "a\nb", false},
		{"invalid UTF-8", "a\xffb", false, "", true},
		{"too short", "   ", false, "", true},
		{"only ZWJ", "\u200d", false, "", true},
		{"only ZWJs", "\u200d\u200d", true, "", true},
		{"only grapheme joiner", "\u034f", false, "", true},
		{"only variation selector", "\ufe0f", false, "", true},
		{"only combining accents", "\u0301\u0301", false, "", true},
		{"ZWJ around spaces", "\u200d \u200d", true, "", true},
		{"accented letter composed (#1026)", "e\u0301", false, "\u00e9", false},
		{"decomposed region composed (#1026)", "Narin\u0303o", true, "Nari\u00f1o", false},
		{"full-width punctuation kept (#1026)", "（水洗）", false, "（水洗）", false},
		{"too long", "abcdef", false, "", true},
	}
	for _, c := range cases {
		maxLen := 10
		if c.name == "too long" {
			maxLen = 3
		}
		clean := cleanText
		if c.multiline {
			clean = cleanMultiline
		}
		got, err := clean("name", c.in, 1, maxLen)
		if (err != nil) != c.wantErr || got != c.want {
			t.Errorf("%s: got %q, %v; want %q, err %v", c.name, got, err, c.want, c.wantErr)
			continue
		}
		var ae *apiError
		if err != nil && (!errors.As(err, &ae) || ae.code != CodeBadInput || ae.field != "name") {
			t.Errorf("%s: want BAD_USER_INPUT naming the field, got %#v", c.name, err)
		}
	}
}

func TestLocationUpdate(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	yes, no := true, false
	cases := []struct {
		name      string
		lat, lng  *float64
		clear     *bool
		wantClear bool
		wantField string
	}{
		{"nothing", nil, nil, nil, false, ""},
		{"pair", f(25), f(121.5), nil, false, ""},
		{"lat alone", f(25), nil, nil, false, "lng"},
		{"lng alone", nil, f(121.5), nil, false, "lng"},
		{"clear", nil, nil, &yes, true, ""},
		{"clear false", nil, nil, &no, false, ""},
		{"clear with pair", f(25), f(121.5), &yes, false, "clearLocation"},
		{"clear false with pair", f(25), f(121.5), &no, false, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := locationUpdate(tc.lat, tc.lng, tc.clear)
			if tc.wantField == "" {
				if err != nil || got != tc.wantClear {
					t.Fatalf("got %v, %v; want %v, nil", got, err, tc.wantClear)
				}
				return
			}
			var ae *apiError
			if !errors.As(err, &ae) || ae.field != tc.wantField {
				t.Fatalf("err = %v; want field %q", err, tc.wantField)
			}
		})
	}
}

// isAvailable is "buyable now"; onSale is the seller's switch alone, so the
// dashboard can show it for a sold-out option (#318).
func TestToVariantOnSale(t *testing.T) {
	cases := []struct {
		name                  string
		stock                 int
		switchOn              bool
		price                 int64
		wantAvail, wantOnSale bool
	}{
		{"on sale with stock", 3, true, 450, true, true},
		{"on sale, sold out", 0, true, 450, false, true},
		{"off sale with stock", 3, false, 450, false, false},
		{"off sale, sold out", 0, false, 450, false, false},
		{"NT$1 with stock", 3, true, 1, true, true},
		{"legacy NT$0 with stock (#456)", 3, true, 0, false, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			v := toVariant(&store.Variant{Stock: tc.stock, IsAvailable: tc.switchOn, PriceTWD: tc.price})
			if v.IsAvailable != tc.wantAvail || v.OnSale != tc.wantOnSale {
				t.Fatalf("isAvailable = %v, onSale = %v; want %v / %v", v.IsAvailable, v.OnSale, tc.wantAvail, tc.wantOnSale)
			}
		})
	}
}

func TestCanonicalUUID(t *testing.T) {
	const id = "0b7e3c1a-5f2d-4c8e-9a41-3d6f2b8c9e10"
	cases := []struct{ in, want string }{
		{id, id},
		{"0B7E3C1A-5F2D-4C8E-9A41-3D6F2B8C9E10", id},
		{"{" + id + "}", id},
		{"urn:uuid:" + id, "urn:uuid:" + id}, // refused by isUUID (#585)
		{"0b7e3c1a5f2d4c8e9a413d6f2b8c9e10", id},
		{"not-a-uuid", "not-a-uuid"},
		{"", ""},
	}
	for _, tc := range cases {
		if got := canonicalUUID(tc.in); got != tc.want {
			t.Errorf("canonicalUUID(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

// TestIsUUID: only the spellings Postgres' uuid type also reads (#333, #585).
func TestIsUUID(t *testing.T) {
	const id = "0b7e3c1a-5f2d-4c8e-9a41-3d6f2b8c9e10"
	cases := []struct {
		in   string
		want bool
	}{
		{id, true},
		{"0B7E3C1A-5F2D-4C8E-9A41-3D6F2B8C9E10", true},
		{"{" + id + "}", true},
		{"0b7e3c1a5f2d4c8e9a413d6f2b8c9e10", true},
		{"x" + id + "y", false},
		{"(" + id + ")", false},
		{"{" + id + ")", false},
		{"urn:uuid:" + id, false},
		{"URN:UUID:" + id, false},
		{"urn:", false},
		{"not-a-uuid", false},
		{"", false},
	}
	for _, tc := range cases {
		if got := isUUID(tc.in); got != tc.want {
			t.Errorf("isUUID(%q) = %v, want %v", tc.in, got, tc.want)
		}
		if err := requireUUID("id", tc.in); (err == nil) != tc.want {
			t.Errorf("requireUUID(%q) = %v", tc.in, err)
		}
	}
}

func TestCheckLineupOtherSpellings(t *testing.T) {
	const a, b = "0b7e3c1a-5f2d-4c8e-9a41-3d6f2b8c9e10", "1c8f4d2b-6a3e-4d9f-8b52-4e7a3c9d0f21"
	cases := []struct {
		name string
		want []string
		ok   bool
	}{
		{"canonical", []string{b, a}, true},
		{"uppercase", []string{strings.ToUpper(b), a}, true},
		{"braces", []string{"{" + a + "}", b}, true},
		{"same id twice in two spellings", []string{a, strings.ToUpper(a)}, false},
		{"missing", []string{a}, false},
		{"unknown", []string{a, "2d9a5e3c-7b4f-4e0a-9c63-5f8b4d0e1a32"}, false},
	}
	for _, tc := range cases {
		if err := checkLineup([]string{a, b}, tc.want); (err == nil) != tc.ok {
			t.Errorf("%s: err = %v, want ok %v", tc.name, err, tc.ok)
		}
	}
}

func TestStoreFilterPriceBounds(t *testing.T) {
	for _, tc := range []struct {
		name    string
		in      int
		want    int64
		wantErr bool
	}{
		{"zero", 0, 0, false},
		{"ordinary", 1200, 1200, false},
		{"int4 max", math.MaxInt32, math.MaxInt32, false},
		{"just above int4 (#430)", math.MaxInt32 + 1, math.MaxInt32, false},
		{"three billion (#430)", 3_000_000_000, math.MaxInt32, false},
		{"negative", -1, 0, true},
	} {
		v := tc.in
		for _, field := range []string{"min", "max"} {
			in := &model.CoffeeFilter{}
			if field == "min" {
				in.MinPriceTwd = &v
			} else {
				in.MaxPriceTwd = &v
			}
			f, err := storeFilter(in)
			if tc.wantErr {
				if err == nil {
					t.Errorf("%s %s: accepted", field, tc.name)
				}
				continue
			}
			got := f.MinPriceTWD
			if field == "max" {
				got = f.MaxPriceTWD
			}
			if err != nil || got == nil || *got != tc.want {
				t.Errorf("%s %s: got %v, %v; want %d", field, tc.name, got, err, tc.want)
			}
		}
	}
}

func TestEmptyShopUpdate(t *testing.T) {
	s, f := "x", 1.0
	for _, tc := range []struct {
		name string
		p    store.UpdateShopParams
		want bool
	}{
		{"nothing", store.UpdateShopParams{}, true},
		{"name", store.UpdateShopParams{Name: &s}, false},
		{"description", store.UpdateShopParams{Description: &s}, false},
		{"logo cleared", store.UpdateShopParams{LogoURL: new(string)}, false},
		{"banner", store.UpdateShopParams{BannerURL: &s}, false},
		{"city", store.UpdateShopParams{City: &s}, false},
		{"location", store.UpdateShopParams{Lat: &f, Lng: &f}, false},
		{"clear location", store.UpdateShopParams{ClearLocation: true}, false},
	} {
		if got := emptyShopUpdate(tc.p); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestEmptyCoffeeUpdate(t *testing.T) {
	s, n := "x", 1500
	for _, tc := range []struct {
		name string
		p    store.UpdateCoffeeParams
		want bool
	}{
		{"nothing", store.UpdateCoffeeParams{}, true},
		{"name", store.UpdateCoffeeParams{Name: &s}, false},
		{"description cleared", store.UpdateCoffeeParams{Description: new(string)}, false},
		{"origin", store.UpdateCoffeeParams{OriginCountryID: &s}, false},
		{"variety", store.UpdateCoffeeParams{VarietyID: &s}, false},
		{"clear variety", store.UpdateCoffeeParams{ClearVariety: true}, false},
		{"process", store.UpdateCoffeeParams{ProcessingMethodID: &s}, false},
		{"roast", store.UpdateCoffeeParams{RoastLevel: &s}, false},
		{"clear roast", store.UpdateCoffeeParams{ClearRoastLevel: true}, false},
		{"notes", store.UpdateCoffeeParams{FlavorNotes: []string{"Citrus"}}, false},
		{"photos cleared", store.UpdateCoffeeParams{ImageURLs: []string{}}, false},
		{"producer", store.UpdateCoffeeParams{Producer: &s}, false},
		{"region", store.UpdateCoffeeParams{Region: &s}, false},
		{"altitude", store.UpdateCoffeeParams{SetAltitude: true, AltitudeMinM: &n}, false},
		{"brew cleared", store.UpdateCoffeeParams{SetBrewMethod: true}, false},
		{"harvest cleared", store.UpdateCoffeeParams{SetHarvestYear: true}, false},
	} {
		if got := emptyCoffeeUpdate(tc.p); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

// #549: NaN and infinities are refused here, not by the DB CHECK as INTERNAL.
func TestValidateCoords(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	nan, inf := math.NaN(), math.Inf(1)
	cases := []struct {
		name      string
		lat, lng  *float64
		wantField string
	}{
		{"none", nil, nil, ""},
		{"taipei", f(25.03), f(121.56), ""},
		{"edges", f(-90), f(180), ""},
		{"lat high", f(90.01), f(121), "lat"},
		{"lng low", f(25), f(-180.5), "lng"},
		{"lat NaN", f(nan), f(121), "lat"},
		{"lng NaN", f(25), f(nan), "lng"},
		{"lat +Inf", f(inf), f(121), "lat"},
		{"lng -Inf", f(25), f(-inf), "lng"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := validateCoords(tc.lat, tc.lng)
			if tc.wantField == "" {
				if err != nil {
					t.Fatalf("err = %v; want nil", err)
				}
				return
			}
			var ae *apiError
			if !errors.As(err, &ae) || ae.code != CodeBadInput || ae.field != tc.wantField {
				t.Fatalf("err = %#v; want BAD_USER_INPUT on %q", err, tc.wantField)
			}
		})
	}
}

// A foreign-key refusal on a comment / save / follow insert: only the
// viewer's own row gone signs them out; a deleted coffee or shop is
// NOT_FOUND (#658).
func TestErrMissingReference(t *testing.T) {
	cases := []struct {
		constraint, want string
	}{
		{"comments_user_id_fkey", CodeUnauthenticated},
		{"saved_coffees_user_id_fkey", CodeUnauthenticated},
		{"shop_follows_user_id_fkey", CodeUnauthenticated},
		{"comments_coffee_id_fkey", CodeNotFound},
		{"saved_coffees_coffee_id_fkey", CodeNotFound},
		{"shop_follows_shop_id_fkey", CodeNotFound},
		{"", CodeNotFound},
	}
	for _, tc := range cases {
		err := errMissingReference(&store.ConstraintError{Kind: store.ErrInvalidReference, Constraint: tc.constraint}, "coffee")
		if got := codeOf(err); got != tc.want {
			t.Errorf("%q: code %s, want %s", tc.constraint, got, tc.want)
		}
	}
}

func TestCartWriteErr(t *testing.T) {
	other := errors.New("boom")
	cases := []struct {
		name string
		err  error
		want string // error code; "" means the error passes through unchanged
	}{
		{"variant gone", &store.ConstraintError{Kind: store.ErrInvalidReference, Constraint: "cart_items_variant_id_fkey"}, CodeNotFound},
		{"user gone", &store.ConstraintError{Kind: store.ErrInvalidReference, Constraint: "cart_items_user_id_fkey"}, CodeUnauthenticated},
		{"other error", other, ""},
		{"nil", nil, ""},
	}
	for _, tc := range cases {
		got := cartWriteErr(tc.err)
		if tc.want == "" {
			if got != tc.err {
				t.Errorf("%s: got %v, want %v unchanged", tc.name, got, tc.err)
			}
			continue
		}
		if c := codeOf(got); c != tc.want {
			t.Errorf("%s: code %s, want %s", tc.name, c, tc.want)
		}
	}
}

// TestDuplicateTextCheck: a duplicate contact-checks every copied text
// field, not only the name (#1090).
func TestDuplicateTextCheck(t *testing.T) {
	clean := store.Coffee{Description: "Bright and floral.", FlavorNotes: []string{"茉莉花", "檸檬"}, Producer: "Kochere 合作社", Region: "耶加雪菲"}
	cases := []struct {
		name  string
		edit  func(c *store.Coffee)
		field string // "" = accepted
	}{
		{"clean", func(c *store.Coffee) {}, ""},
		{"empty fields", func(c *store.Coffee) { *c = store.Coffee{} }, ""},
		{"description", func(c *store.Coffee) { c.Description = "訂購請打0912345678" }, "description"},
		{"flavour note", func(c *store.Coffee) { c.FlavorNotes = []string{"茉莉花", "LINE: @monicafe"} }, "flavorNotes"},
		{"producer", func(c *store.Coffee) { c.Producer = "call 0912-345-678" }, "producer"},
		{"region", func(c *store.Coffee) { c.Region = "0912345678" }, "region"},
		{"first field named", func(c *store.Coffee) { c.Region = "0912345678"; c.Description = "0912345678" }, "description"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			c := clean
			c.FlavorNotes = append([]string(nil), clean.FlavorNotes...)
			tc.edit(&c)
			err := duplicateTextCheck(&c)
			if tc.field == "" {
				if err != nil {
					t.Fatalf("got %v, want accepted", err)
				}
				return
			}
			var ae *apiError
			if !errors.As(err, &ae) || ae.code != CodeContactInfo || ae.field != tc.field {
				t.Fatalf("got %v, want CONTACT_INFO on %s", err, tc.field)
			}
		})
	}
}

func TestDuplicateName(t *testing.T) {
	str := func(s string) *string { return &s }
	cases := []struct {
		name   string
		source string
		given  *string
		want   string
		code   string
	}{
		{"default copy", "Ethiopia Guji", nil, "Ethiopia Guji (copy)", ""},
		{"given name cleaned", "Ethiopia Guji", str("  Guji 2  "), "Guji 2", ""},
		{"empty given name", "Ethiopia Guji", str("   "), "", CodeBadInput},
		{"given name with contact", "Ethiopia Guji", str("Guji 0912-345-678"), "", CodeContactInfo},
		// A stored name from before the filter: the copy is a new listing (#871).
		{"legacy stored name, no name given", "訂購請打0912345678", nil, "", CodeContactInfo},
		{"legacy stored name repeated", "訂購請打0912345678", str("訂購請打0912345678 (copy)"), "", CodeContactInfo},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := duplicateName(tc.source, tc.given)
			if tc.code != "" {
				var ae *apiError
				if !errors.As(err, &ae) || ae.code != tc.code {
					t.Fatalf("err = %v, want code %s", err, tc.code)
				}
				return
			}
			if err != nil || got != tc.want {
				t.Fatalf("got %q, %v; want %q", got, err, tc.want)
			}
		})
	}
}

// TestValidateRefs: any accepted spelling of a known ID passes and is rewritten
// to the stored one (#950); unknown IDs are refused.
func TestValidateRefs(t *testing.T) {
	const id = "0b7e3c1a-5f2d-4c8e-9a41-3d6f2b8c9e10"
	const other = "7c9d2e4f-1a3b-4d5c-8e6f-0a1b2c3d4e5f"
	r := &Resolver{refs: &refCache{now: time.Now, load: func(context.Context) (*refSnapshot, error) {
		return &refSnapshot{
			originBy:  map[string]*model.OriginCountry{id: {ID: id}},
			varietyBy: map[string]*model.CoffeeVariety{id: {ID: id}},
			methodBy:  map[string]*model.ProcessingMethod{id: {ID: id}},
		}, nil
	}}}
	cases := []struct {
		name, in string
		ok       bool
	}{
		{"lower", id, true},
		{"upper", strings.ToUpper(id), true},
		{"braced", "{" + id + "}", true},
		{"braced upper", "{" + strings.ToUpper(id) + "}", true},
		{"no hyphens", strings.ReplaceAll(id, "-", ""), true},
		{"unknown", other, false},
		{"unknown upper", strings.ToUpper(other), false},
		{"not a uuid", "nope", false},
		{"empty", "", false},
	}
	for _, tc := range cases {
		for i, field := range []string{"originCountryId", "varietyId", "processingMethodId"} {
			t.Run(tc.name+"/"+field, func(t *testing.T) {
				got := tc.in
				var args [3]*string
				args[i] = &got
				err := r.validateRefs(context.Background(), args[0], args[1], args[2])
				if !tc.ok {
					var ae *apiError
					if !errors.As(err, &ae) || ae.field != field {
						t.Fatalf("err = %v, want bad input on %s", err, field)
					}
					return
				}
				if err != nil {
					t.Fatalf("validateRefs(%q): %v", tc.in, err)
				}
				if got != id {
					t.Errorf("rewritten to %q, want %q", got, id)
				}
			})
		}
	}
}

// Filter lengths are measured on the cleaned value (#1041).
func TestBoundedFilterText(t *testing.T) {
	note30 := strings.Repeat("a", 29) + "é"
	for _, tc := range []struct {
		name string
		in   string
		max  int
		ok   bool
		want string
	}{
		{"composed at the cap", note30, 30, true, note30},
		{"decomposed, at the cap once composed", strings.Repeat("a", 29) + "e\u0301", 30, true, note30},
		{"spaces and zero-width space around", "  \u200b" + note30 + "\ufeff ", 30, true, note30},
		{"one over", strings.Repeat("a", 31), 30, false, ""},
		{"blank is no filter", " \u200b ", 30, true, ""},
		{"city at the cap with spaces", " " + strings.Repeat("台", 40) + " ", 40, true, strings.Repeat("台", 40)},
		{"city one over", strings.Repeat("台", 41), 40, false, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := boundedFilterText("flavorNote", tc.in, tc.max)
			if !tc.ok {
				if err == nil {
					t.Fatalf("got %v, want an error", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("error %v", err)
			}
			if (got == nil) != (tc.want == "") || (got != nil && *got != tc.want) {
				t.Fatalf("got %v, want %q", got, tc.want)
			}
		})
	}
	long := strings.Repeat("a", 29) + "e\u0301"
	if f, err := storeFilter(&model.CoffeeFilter{FlavorNote: &long}); err != nil || f.FlavorNote == nil || *f.FlavorNote != note30 {
		t.Fatalf("storeFilter flavorNote = %v, %v", f.FlavorNote, err)
	}
}

// Exact-match filter values are cleaned the way stored text is (#1029).
func TestFilterText(t *testing.T) {
	for _, tc := range []struct {
		in   string
		want *string
	}{
		{"", nil},
		{"   ", nil},
		{"\u200b", nil},
		{"Cafe\u0301", strPtr("Café")},
		{" \u200bCafé\ufeff ", strPtr("Café")},
		{"台北市", strPtr("台北市")},
		{"Narin\u0303o", strPtr("Nariño")},
		{"👩\u200d🌾", strPtr("👩\u200d🌾")}, // ZWJ kept, as searchTerms
		{"ｆｕｌｌ", strPtr("ｆｕｌｌ")},         // NFC, not NFKC: stored text keeps full-width
	} {
		got := filterText(tc.in)
		if (got == nil) != (tc.want == nil) || (got != nil && *got != *tc.want) {
			t.Errorf("filterText(%q) = %v, want %v", tc.in, got, tc.want)
		}
	}
	dec := "Cafe\u0301 "
	f, err := storeFilter(&model.CoffeeFilter{FlavorNote: &dec})
	if err != nil || f.FlavorNote == nil || *f.FlavorNote != "Café" {
		t.Fatalf("storeFilter flavorNote = %v, %v", f.FlavorNote, err)
	}
}

func TestExpectedImageURLs(t *testing.T) {
	nine := make([]string, maxCoffeeImages+1)
	cases := []struct {
		name       string
		urls       []string
		withImages bool
		want       []string
		wantErr    bool
	}{
		{"omitted", nil, true, nil, false},
		{"omitted without images", nil, false, nil, false},
		{"empty gallery", []string{}, true, []string{}, false},
		{"trimmed, order and repeats kept", []string{" a ", "b", "a"}, true, []string{"a", "b", "a"}, false},
		{"without imageUrls", []string{"a"}, false, nil, true},
		{"too many", nine, true, nil, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := expectedImageURLs(tc.urls, tc.withImages)
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Errorf("got %#v, want %#v", got, tc.want)
			}
		})
	}
}
