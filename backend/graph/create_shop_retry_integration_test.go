package graph_test

import (
	"fmt"
	"testing"
	"time"
)

// TestCreateShopRetry: sending createShop again (a double submit, or a retry
// after a lost response) is the "owner" conflict, not "slug", though the
// repeated slug is the index Postgres reports (#859). Another seller's slug is
// still a "slug" conflict. Requires TEST_DATABASE_URL.
func TestCreateShopRetry(t *testing.T) {
	url, _ := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	seller, _ := register(t, url, "retryshop+"+run+"@example.com")
	other, _ := register(t, url, "retryshop2+"+run+"@example.com")
	const m = `mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`
	in := map[string]any{"in": map[string]any{"slug": "retry-" + run, "name": "重試", "description": "", "city": "台中市"}}
	seller.mustDo(m, in, nil)

	for _, tc := range []struct {
		name  string
		c     *gqlClient
		vars  map[string]any
		field string
	}{
		{"same input again", seller, in, "owner"},
		{"new slug, same seller", seller, map[string]any{"in": map[string]any{"slug": "retry-b-" + run, "name": "重試", "description": "", "city": "台中市"}}, "owner"},
		{"another seller, taken slug", other, in, "slug"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tc.c.t = t
			r := tc.c.do(m, tc.vars, nil)
			if len(r.Errors) == 0 {
				t.Fatal("expected a CONFLICT error")
			}
			ext := r.Errors[0].Extensions
			if ext["code"] != "CONFLICT" || ext["field"] != tc.field {
				t.Fatalf("got code %v field %v (%s), want CONFLICT / %s", ext["code"], ext["field"], r.Errors[0].Message, tc.field)
			}
		})
	}
}
