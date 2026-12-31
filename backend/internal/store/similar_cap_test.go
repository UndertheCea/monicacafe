package store_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestSimilarCandidateCap (#812): each candidate group (same origin, same
// process, a shared note) is cut to its newest coffees before scoring, so an
// older coffee of a broad group drops out, unless it also shares a smaller
// group. Requires TEST_DATABASE_URL.
func TestSimilarCandidateCap(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	run := fmt.Sprintf("%d", time.Now().UnixNano())

	err := s.InTx(ctx, func(tx *store.Store) error {
		db := tx.RawDB()
		ref := func(q, name string) string {
			var id string
			if err := db.QueryRow(ctx, q, name+"-"+run).Scan(&id); err != nil {
				t.Fatalf("%s: %v", q, err)
			}
			return id
		}
		const origin = `INSERT INTO origin_countries (name_en, name_zh, region) VALUES ($1, $1, 'Test') RETURNING id`
		const process = `INSERT INTO processing_methods (name_en, name_zh) VALUES ($1, $1) RETURNING id`
		broad := ref(origin, "cap-broad")
		pSrc, pOther := ref(process, "cap-src"), ref(process, "cap-other")

		shops := seedShops(t, ctx, tx, "cap"+run, []struct {
			name              string
			published, drafts int
		}{{"cap a " + run, 0, 0}, {"cap b " + run, 0, 0}, {"cap c " + run, 0, 0}})
		// age: minutes before now; a larger age is older.
		mk := func(shop int, name, process string, age int) string {
			t.Helper()
			co, err := tx.CreateCoffee(ctx, store.CreateCoffeeParams{
				ShopID: shops[shop], Name: name, Slug: fmt.Sprintf("cap-%s-%s", name, run), OriginCountryID: broad,
				ProcessingMethodID: process, RoastLevel: lightRoast, FlavorNotes: []string{name + "-" + run[len(run)-8:]},
			})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(ctx, `UPDATE coffees SET is_published = true, created_at = now() - make_interval(mins => $2) WHERE id = $1`,
				co.ID, age); err != nil {
				t.Fatal(err)
			}
			return co.ID
		}
		src := mk(0, "src", pSrc, 0)
		oldBoth := mk(1, "old-both", pSrc, 30) // origin + process: 5
		oldOrigin := mk(1, "old-origin", pOther, 20)
		newer1 := mk(1, "new-1", pOther, 2)
		newer2 := mk(1, "new-2", pOther, 1)

		cases := []struct {
			name string
			cap  int
			want []string
		}{
			{"uncapped: every origin match, best score first", 200, []string{oldBoth, newer2, newer1, oldOrigin}},
			// The origin group keeps new-2 and new-1; old-both is still the
			// only one of its process.
			{"capped at 2", 2, []string{oldBoth, newer2, newer1}},
			{"capped at 1", 1, []string{oldBoth, newer2}},
		}
		for _, tc := range cases {
			restore := store.SimilarCandidatesForTest(tc.cap)
			got, err := tx.SimilarCoffees(ctx, src, 10)
			restore()
			if err != nil {
				t.Fatal(err)
			}
			ids := make([]string, len(got))
			for i, c := range got {
				ids[i] = c.ID
			}
			if !slices.Equal(ids, tc.want) {
				t.Errorf("%s: similar = %v, want %v", tc.name, ids, tc.want)
			}
		}

		// A suspended shop's newest coffees don't take the group's places and
		// then drop out after the cap (#964): with a cap of 2 the same three
		// public coffees are found as without them.
		mk(2, "suspended-1", pOther, 0)
		mk(2, "suspended-2", pOther, 0)
		if _, err := db.Exec(ctx, `UPDATE shops SET suspended_at = now() WHERE id = $1`, shops[2]); err != nil {
			t.Fatal(err)
		}
		restore := store.SimilarCandidatesForTest(2)
		got, err := tx.SimilarCoffees(ctx, src, 10)
		restore()
		if err != nil {
			t.Fatal(err)
		}
		ids := make([]string, len(got))
		for i, c := range got {
			ids[i] = c.ID
		}
		if want := []string{oldBoth, newer2, newer1}; !slices.Equal(ids, want) {
			t.Errorf("capped at 2 beside a suspended shop: similar = %v, want %v", ids, want)
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}

// TestSimilarCandidateTies (#1067): coffees that share one created_at (rows
// inserted in one transaction, like the reference seeds) are cut at the cap by
// id, so the same candidates are scored on every request: the highest ids.
// Requires TEST_DATABASE_URL.
func TestSimilarCandidateTies(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	run := fmt.Sprintf("%d", time.Now().UnixNano())

	err := s.InTx(ctx, func(tx *store.Store) error {
		db := tx.RawDB()
		var origin, pSrc, pOther string
		if err := db.QueryRow(ctx, `INSERT INTO origin_countries (name_en, name_zh, region) VALUES ($1, $1, 'Test') RETURNING id`,
			"tie-"+run).Scan(&origin); err != nil {
			t.Fatal(err)
		}
		for name, p := range map[string]*string{"src": &pSrc, "other": &pOther} {
			if err := db.QueryRow(ctx, `INSERT INTO processing_methods (name_en, name_zh) VALUES ($1, $1) RETURNING id`,
				"tie-"+name+"-"+run).Scan(p); err != nil {
				t.Fatal(err)
			}
		}
		shops := seedShops(t, ctx, tx, "tie"+run, []struct {
			name              string
			published, drafts int
		}{{"tie a " + run, 0, 0}, {"tie b " + run, 0, 0}})
		mk := func(shop int, name, process string) string {
			t.Helper()
			co, err := tx.CreateCoffee(ctx, store.CreateCoffeeParams{
				ShopID: shops[shop], Name: name, Slug: fmt.Sprintf("tie-%s-%s", name, run), OriginCountryID: origin,
				ProcessingMethodID: process, RoastLevel: lightRoast, FlavorNotes: []string{name + "-" + run[len(run)-8:]},
			})
			if err != nil {
				t.Fatal(err)
			}
			// One timestamp for all, as in a single seeding transaction.
			if _, err := db.Exec(ctx, `UPDATE coffees SET is_published = true, created_at = '2026-01-01T00:00:00Z' WHERE id = $1`,
				co.ID); err != nil {
				t.Fatal(err)
			}
			return co.ID
		}
		src := mk(0, "src", pSrc)
		var tied []string
		for i := range 6 {
			tied = append(tied, mk(1, fmt.Sprintf("tied-%d", i), pOther))
		}
		// The two highest ids, then listed by id (the final order's tie-break).
		slices.Sort(tied)
		want := slices.Clone(tied[len(tied)-2:])

		restore := store.SimilarCandidatesForTest(2)
		defer restore()
		for range 3 {
			got, err := tx.SimilarCoffees(ctx, src, 10)
			if err != nil {
				t.Fatal(err)
			}
			ids := make([]string, len(got))
			for i, c := range got {
				ids[i] = c.ID
			}
			if !slices.Equal(ids, want) {
				t.Fatalf("similar = %v, want the two highest ids %v", ids, want)
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}
