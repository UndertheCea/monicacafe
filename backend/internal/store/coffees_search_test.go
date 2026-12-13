package store_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestListCoffeesSearchFlavorNote: the keyword search (what a flavour-note chip
// on the coffee page links to, #227) finds a coffee by one of its notes.
func TestListCoffeesSearchFlavorNote(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	errRollback := errors.New("rollback")

	err := s.InTx(ctx, func(tx *store.Store) error {
		origins, err := tx.OriginCountries(ctx)
		if err != nil {
			return err
		}
		methods, err := tx.ProcessingMethods(ctx)
		if err != nil {
			return err
		}
		u, err := tx.CreateUser(ctx, "note-"+suffix+"@example.test", "x", "s")
		if err != nil {
			return err
		}
		sh, err := tx.CreateShop(ctx, store.CreateShopParams{OwnerID: u.ID, Slug: "note-" + suffix, Name: "s", City: "台北市"})
		if err != nil {
			return err
		}
		for name, notes := range map[string][]string{"plain": {"巧克力"}, "floral": {"茉莉花", "Peach"}} {
			if _, err := tx.CreateCoffee(ctx, store.CreateCoffeeParams{
				ShopID: sh.ID, Name: name, Slug: name + "-" + suffix, OriginCountryID: origins[0].ID,
				ProcessingMethodID: methods[0].ID, RoastLevel: lightRoast, FlavorNotes: notes,
			}); err != nil {
				return err
			}
		}
		for _, term := range []string{"茉莉花", "peach"} {
			f := store.CoffeeFilter{ShopID: &sh.ID, IncludeUnpublished: true, SearchTerms: []string{term}}
			cs, total, err := tx.ListCoffees(ctx, f, store.SortNewest, 10, 0)
			if err != nil {
				return err
			}
			if total != 1 || len(cs) != 1 || cs[0].Name != "floral" {
				t.Errorf("search %q: total %d, want only the floral coffee", term, total)
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}

// TestListCoffeesSearchSynonyms: a word finds coffees whose seller wrote it in
// the other language or in traditional characters (#269), and every word must
// still match (AND across words).
func TestListCoffeesSearchSynonyms(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	errRollback := errors.New("rollback")

	err := s.InTx(ctx, func(tx *store.Store) error {
		origins, err := tx.OriginCountries(ctx)
		if err != nil {
			return err
		}
		var ethiopia, colombia string
		for _, o := range origins {
			switch o.NameEn {
			case "Ethiopia":
				ethiopia = o.ID
			case "Colombia":
				colombia = o.ID
			}
		}
		varieties, err := tx.CoffeeVarieties(ctx)
		if err != nil {
			return err
		}
		var geisha string
		for _, v := range varieties {
			if v.Name == "Geisha" {
				geisha = v.ID
			}
		}
		methods, err := tx.ProcessingMethods(ctx)
		if err != nil {
			return err
		}
		u, err := tx.CreateUser(ctx, "syn-"+suffix+"@example.test", "x", "s")
		if err != nil {
			return err
		}
		sh, err := tx.CreateShop(ctx, store.CreateShopParams{OwnerID: u.ID, Slug: "syn-" + suffix, Name: "s", City: "台北市"})
		if err != nil {
			return err
		}
		for _, c := range []struct {
			name, origin, region string
			variety              *string
		}{
			{"yirga", ethiopia, "耶加雪菲", nil},
			{"gesha", colombia, "Huila", &geisha},
		} {
			if _, err := tx.CreateCoffee(ctx, store.CreateCoffeeParams{
				ShopID: sh.ID, Name: c.name, Slug: c.name + "-" + suffix, OriginCountryID: c.origin,
				ProcessingMethodID: methods[0].ID, RoastLevel: lightRoast, Region: c.region, VarietyID: c.variety,
			}); err != nil {
				return err
			}
		}
		for _, tc := range []struct {
			q    []string
			want []string
		}{
			{[]string{"Yirgacheffe"}, []string{"yirga"}},
			{[]string{"埃塞俄比亚"}, []string{"yirga"}},
			{[]string{"瑰夏"}, []string{"gesha"}},
			{[]string{"薇拉", "藝伎"}, []string{"gesha"}},
			{[]string{"薇拉", "Yirgacheffe"}, nil},
		} {
			f := store.CoffeeFilter{ShopID: &sh.ID, IncludeUnpublished: true, SearchTerms: tc.q}
			cs, total, err := tx.ListCoffees(ctx, f, store.SortNewest, 10, 0)
			if err != nil {
				return err
			}
			var got []string
			for _, c := range cs {
				got = append(got, c.Name)
			}
			if total != len(tc.want) || fmt.Sprint(got) != fmt.Sprint(tc.want) {
				t.Errorf("search %q: got %v (total %d), want %v", tc.q, got, total, tc.want)
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}

// TestListCoffeesSearchPaths: the trigram-indexed search (#691) and the
// row-by-row filter find exactly the same coffees, through every field a word
// can match; a word never matches across two fields of coffee_search_text.
func TestListCoffeesSearchPaths(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	errRollback := errors.New("rollback")

	err := s.InTx(ctx, func(tx *store.Store) error {
		origins, err := tx.OriginCountries(ctx)
		if err != nil {
			return err
		}
		methods, err := tx.ProcessingMethods(ctx)
		if err != nil {
			return err
		}
		varieties, err := tx.CoffeeVarieties(ctx)
		if err != nil {
			return err
		}
		u, err := tx.CreateUser(ctx, "paths-"+suffix+"@example.test", "x", "s")
		if err != nil {
			return err
		}
		sh, err := tx.CreateShop(ctx, store.CreateShopParams{OwnerID: u.ID, Slug: "paths-" + suffix, Name: "Paths 焙煎所", City: "台北市"})
		if err != nil {
			return err
		}
		year := 2019
		o0, o1, m0, m1, v0 := origins[0], origins[1], methods[0], methods[1], varieties[0]
		for _, c := range []store.CreateCoffeeParams{
			{Name: "Quokka 一號", Description: "Wombat note", OriginCountryID: o0.ID, ProcessingMethodID: m0.ID,
				FlavorNotes: []string{"Lychee", "Tamarind"}, Producer: "Finca Zorro", Region: "Valle Lindo", VarietyID: &v0.ID},
			{Name: "Platypus", Description: "其他", OriginCountryID: o1.ID, ProcessingMethodID: m1.ID,
				FlavorNotes: []string{"Cacao"}, Producer: "Lodge", Region: "Hillside", HarvestYear: &year},
		} {
			c.ShopID, c.Slug, c.RoastLevel = sh.ID, "paths-"+strings.ToLower(c.Region[:4])+"-"+suffix, lightRoast
			if _, err := tx.CreateCoffee(ctx, c); err != nil {
				return err
			}
		}
		for _, tc := range []struct {
			words []string
			want  []string
		}{
			{[]string{"quokka"}, []string{"Quokka 一號"}},          // name
			{[]string{"WOMBAT"}, []string{"Quokka 一號"}},          // description
			{[]string{"zorro"}, []string{"Quokka 一號"}},           // producer
			{[]string{"lindo"}, []string{"Quokka 一號"}},           // region
			{[]string{"2019"}, []string{"Platypus"}},             // harvest year
			{[]string{"tamarind"}, []string{"Quokka 一號"}},        // second flavour note
			{[]string{"焙煎所"}, []string{"Platypus", "Quokka 一號"}}, // shop name
			{[]string{o1.NameEn}, []string{"Platypus"}},          // origin, English
			{[]string{o1.NameZh}, []string{"Platypus"}},          // origin, Chinese
			{[]string{m1.NameEn}, []string{"Platypus"}},          // process
			{[]string{v0.Name}, []string{"Quokka 一號"}},           // variety
			{[]string{"quokka", "lychee"}, []string{"Quokka 一號"}},
			{[]string{"quokka", "cacao"}, nil},
			{[]string{"號"}, []string{"Quokka 一號"}}, // too short for trigrams
			{[]string{"LycheeTamarind"}, nil},      // across two notes
			{[]string{"lindo2019"}, nil},           // across region and year
			{[]string{"Lychee\x1fTamarind"}, nil},  // the separator itself
		} {
			for _, filtered := range []bool{false, true} {
				restore := func() {}
				if filtered {
					restore = store.FilteredSearchForTest()
				}
				f := store.CoffeeFilter{ShopID: &sh.ID, IncludeUnpublished: true, SearchTerms: tc.words}
				cs, total, err := tx.ListCoffees(ctx, f, store.SortNewest, 10, 0)
				restore()
				if err != nil {
					return fmt.Errorf("%q (filtered %v): %w", tc.words, filtered, err)
				}
				var got []string
				for _, c := range cs {
					got = append(got, c.Name)
				}
				slices.Sort(got)
				if total != len(tc.want) || !slices.Equal(got, tc.want) {
					t.Errorf("search %q (filtered %v): got %q (total %d), want %q", tc.words, filtered, got, total, tc.want)
				}
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}

// TestListCoffeesFlavorNoteFilter (#809): the API's flavorNote filter matches a
// whole note case-insensitively, never part of one.
func TestListCoffeesFlavorNoteFilter(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	errRollback := errors.New("rollback")

	err := s.InTx(ctx, func(tx *store.Store) error {
		origins, err := tx.OriginCountries(ctx)
		if err != nil {
			return err
		}
		methods, err := tx.ProcessingMethods(ctx)
		if err != nil {
			return err
		}
		u, err := tx.CreateUser(ctx, "notef-"+suffix+"@example.test", "x", "s")
		if err != nil {
			return err
		}
		sh, err := tx.CreateShop(ctx, store.CreateShopParams{OwnerID: u.ID, Slug: "notef-" + suffix, Name: "s", City: "台北市"})
		if err != nil {
			return err
		}
		for name, notes := range map[string][]string{"stone": {"Peach", "Black Tea"}, "cocoa": {"巧克力", "peach tea"}} {
			if _, err := tx.CreateCoffee(ctx, store.CreateCoffeeParams{
				ShopID: sh.ID, Name: name, Slug: name + "-" + suffix, OriginCountryID: origins[0].ID,
				ProcessingMethodID: methods[0].ID, RoastLevel: lightRoast, FlavorNotes: notes,
			}); err != nil {
				return err
			}
		}
		tests := []struct {
			note string
			want []string
		}{
			{"peach", []string{"stone"}},
			{"PEACH", []string{"stone"}},
			{"black tea", []string{"stone"}},
			{"Peach Tea", []string{"cocoa"}},
			{"巧克力", []string{"cocoa"}},
			{"tea", nil},
			{"", nil},
		}
		for _, tt := range tests {
			f := store.CoffeeFilter{ShopID: &sh.ID, IncludeUnpublished: true, FlavorNote: &tt.note}
			cs, total, err := tx.ListCoffees(ctx, f, store.SortNewest, 10, 0)
			if err != nil {
				return err
			}
			var got []string
			for _, c := range cs {
				got = append(got, c.Name)
			}
			slices.Sort(got)
			if total != len(tt.want) || !slices.Equal(got, tt.want) {
				t.Errorf("flavorNote %q: total %d, got %v, want %v", tt.note, total, got, tt.want)
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}
