package graph_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/graph"
	"github.com/underthecea/monicacafe/backend/internal/ratelimit"
)

// TestPerUserWriteLimits (#793): cart writes, upload signing and the
// account-write bucket (deleteComment, logoutEverywhere, admin mutations)
// each refuse with RATE_LIMITED past their burst, per account. Each bucket is
// spent before the request is looked at, so even refused requests count.
// Requires TEST_DATABASE_URL.
func TestPerUserWriteLimits(t *testing.T) {
	const burst = 2
	rule := ratelimit.Rule{Burst: burst, Per: time.Hour}
	url, _ := newTestServerWith(t, func(r *graph.Resolver) {
		r.Limits = graph.Limits{
			CartUser:         ratelimit.New(rule),
			UploadUser:       ratelimit.New(rule),
			AccountWriteUser: ratelimit.New(rule),
		}
	})
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	missing := "00000000-0000-0000-0000-000000000000"

	cases := []struct {
		name     string
		query    string
		vars     map[string]any
		refusing string // the code the request gets while the bucket has tokens
	}{
		{"addToCart", `mutation($v: ID!) { addToCart(variantId: $v, quantity: 1) { itemCount } }`,
			map[string]any{"v": missing}, graph.CodeNotFound},
		{"createImageUpload", `mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { uploadUrl } }`,
			map[string]any{"in": map[string]any{"kind": "SHOP_LOGO", "targetId": missing, "contentType": "image/png", "byteSize": 100}}, ""},
		{"deleteComment", `mutation($id: ID!) { deleteComment(id: $id) }`,
			map[string]any{"id": missing}, graph.CodeNotFound},
	}
	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			user, _ := register(t, url, fmt.Sprintf("lim%d+%s@example.com", i, run))
			user.t = t
			for n := 0; n < burst; n++ {
				r := user.do(tc.query, tc.vars, nil)
				if len(r.Errors) == 0 {
					continue
				}
				code := r.Errors[0].Extensions["code"]
				if code == graph.CodeRateLimited || (tc.refusing != "" && code != tc.refusing) {
					t.Fatalf("request %d: code %v, want %q within the burst", n+1, code, tc.refusing)
				}
			}
			user.expectCode(graph.CodeRateLimited, tc.query, tc.vars)

			// The bucket is per account: another user is still served.
			other, _ := register(t, url, fmt.Sprintf("lim%do+%s@example.com", i, run))
			other.t = t
			if r := other.do(tc.query, tc.vars, nil); len(r.Errors) > 0 && r.Errors[0].Extensions["code"] == graph.CodeRateLimited {
				t.Fatalf("another account was rate limited too")
			}
		})
	}
}
