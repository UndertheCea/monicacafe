package graph

import (
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestRefreshOutcome (#581): a refresh becomes an access token only for an
// active user whose token version is still the one the rotation saw.
func TestRefreshOutcome(t *testing.T) {
	now := time.Now()
	cases := []struct {
		name    string
		rotated int
		user    store.User
		want    refreshResult
	}{
		{"same version", 3, store.User{TokenVersion: 3}, refreshIssue},
		{"first version", 0, store.User{TokenVersion: 0}, refreshIssue},
		{"signed out everywhere after the rotation", 3, store.User{TokenVersion: 4}, refreshRevokedMeanwhile},
		{"password changed twice after the rotation", 0, store.User{TokenVersion: 2}, refreshRevokedMeanwhile},
		{"suspended", 3, store.User{TokenVersion: 3, SuspendedAt: &now}, refreshSuspended},
		{"suspended after the rotation (version bumped)", 3, store.User{TokenVersion: 4, SuspendedAt: &now}, refreshSuspended},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			u := c.user
			if got := refreshOutcome(c.rotated, &u); got != c.want {
				t.Fatalf("refreshOutcome(%d, version %d) = %d, want %d", c.rotated, u.TokenVersion, got, c.want)
			}
		})
	}
}
