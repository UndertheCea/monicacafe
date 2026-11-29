package store_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestListAndSlugLimits (#587): migration 031 holds the database to the API's
// caps on shop slugs, flavour notes and photo URLs. Each case writes straight
// to the table (as a buggy or second writer would) inside a rolled-back
// transaction, at the edge and one step past it.
func TestListAndSlugLimits(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())

	notes := func(n, size int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = fmt.Sprintf("%d", i) + strings.Repeat("莓", size-1)
		}
		return out
	}
	urls := func(n, size int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = fmt.Sprintf("%d", i) + strings.Repeat("a", size-1)
		}
		return out
	}

	cases := []struct {
		name string
		sql  string // $1 is the shop ID or the coffee ID, $2 the value
		shop bool
		val  any
		want string // the constraint that refuses it; "" = accepted
	}{
		{"slug 48 characters", `UPDATE shops SET slug = $2 WHERE id = $1`, true, strings.Repeat("a", 48), ""},
		{"slug 49 characters", `UPDATE shops SET slug = $2 WHERE id = $1`, true, strings.Repeat("a", 49), "shops_slug_length"},
		{"slug 2 characters", `UPDATE shops SET slug = $2 WHERE id = $1`, true, "ab", "shops_slug_length"},
		{"logo URL 2048", `UPDATE shops SET logo_url = $2 WHERE id = $1`, true, strings.Repeat("a", 2048), ""},
		{"logo URL 2049", `UPDATE shops SET logo_url = $2 WHERE id = $1`, true, strings.Repeat("a", 2049), "shops_logo_url_length"},
		{"banner URL 2049", `UPDATE shops SET banner_url = $2 WHERE id = $1`, true, strings.Repeat("a", 2049), "shops_banner_url_length"},
		{"no logo", `UPDATE shops SET logo_url = $2 WHERE id = $1`, true, nil, ""},
		{"10 notes of 30", `UPDATE coffees SET flavor_notes = $2 WHERE id = $1`, false, notes(10, 30), ""},
		{"no notes", `UPDATE coffees SET flavor_notes = $2 WHERE id = $1`, false, []string{}, ""},
		{"11 notes", `UPDATE coffees SET flavor_notes = $2 WHERE id = $1`, false, notes(11, 5), "coffees_flavor_notes_limit"},
		{"a note of 31", `UPDATE coffees SET flavor_notes = $2 WHERE id = $1`, false, notes(1, 31), "coffees_flavor_notes_limit"},
		{"an empty note", `UPDATE coffees SET flavor_notes = $2 WHERE id = $1`, false, []string{"cocoa", ""}, "coffees_flavor_notes_limit"},
		{"a NULL note", `UPDATE coffees SET flavor_notes = ARRAY['cocoa', NULL] WHERE id = $1 AND $2::text IS NULL`, false, nil, "coffees_flavor_notes_limit"},
		{"8 photos of 2048", `UPDATE coffees SET image_urls = $2 WHERE id = $1`, false, urls(8, 2048), ""},
		{"9 photos", `UPDATE coffees SET image_urls = $2 WHERE id = $1`, false, urls(9, 10), "coffees_image_urls_limit"},
		{"a photo URL of 2049", `UPDATE coffees SET image_urls = $2 WHERE id = $1`, false, urls(1, 2049), "coffees_image_urls_limit"},
	}
	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var got error
			err := s.InTx(ctx, func(tx *store.Store) error {
				origins, err := tx.OriginCountries(ctx)
				if err != nil {
					return err
				}
				methods, err := tx.ProcessingMethods(ctx)
				if err != nil {
					return err
				}
				u, err := tx.CreateUser(ctx, fmt.Sprintf("limits-%s-%d@example.test", suffix, i), "x", "l")
				if err != nil {
					return err
				}
				sh, err := tx.CreateShop(ctx, store.CreateShopParams{OwnerID: u.ID, Slug: fmt.Sprintf("limits-%s-%d", suffix, i), Name: "l", City: "台北市"})
				if err != nil {
					return err
				}
				co, err := tx.CreateCoffee(ctx, store.CreateCoffeeParams{
					ShopID: sh.ID, Name: "l", Slug: fmt.Sprintf("limits-%s-%d", suffix, i), OriginCountryID: origins[0].ID,
					ProcessingMethodID: methods[0].ID, RoastLevel: lightRoast,
				})
				if err != nil {
					return err
				}
				id := co.ID
				if tc.shop {
					id = sh.ID
				}
				_, got = tx.RawDB().Exec(ctx, tc.sql, id, tc.val)
				return errRollback
			})
			if !errors.Is(err, errRollback) {
				t.Fatalf("setup: %v", err)
			}
			var pgErr *pgconn.PgError
			switch {
			case tc.want == "" && got != nil:
				t.Fatalf("want accepted, got %v", got)
			case tc.want == "":
			case !errors.As(got, &pgErr) || pgErr.Code != "23514" || pgErr.ConstraintName != tc.want:
				t.Fatalf("want check violation %s, got %v", tc.want, got)
			}
		})
	}
}
