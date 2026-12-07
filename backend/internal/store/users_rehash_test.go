package store_test

import (
	"context"
	"fmt"
	"testing"
	"time"
)

// TestRehashPasswordKeepsNewerHash: a rehash computed from an old hash must
// not overwrite a password changed in the meantime.
func TestRehashPasswordKeepsNewerHash(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	u, err := s.CreateUser(ctx, fmt.Sprintf("rehash-%d@example.test", time.Now().UnixNano()), "old-hash", "p")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = s.RawDB().Exec(ctx, `DELETE FROM users WHERE id = $1`, u.ID) }()

	if _, err := s.RawDB().Exec(ctx, `UPDATE users SET password_hash = 'changed-hash' WHERE id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.RehashPassword(ctx, u.ID, "old-hash", "rehashed"); err != nil {
		t.Fatal(err)
	}
	got, err := s.UserByID(ctx, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.PasswordHash != "changed-hash" {
		t.Errorf("hash = %q, want changed-hash (stale rehash must not apply)", got.PasswordHash)
	}

	// With the current hash the rehash applies.
	if err := s.RehashPassword(ctx, u.ID, "changed-hash", "rehashed"); err != nil {
		t.Fatal(err)
	}
	got, _ = s.UserByID(ctx, u.ID)
	if got.PasswordHash != "rehashed" {
		t.Errorf("hash = %q, want rehashed", got.PasswordHash)
	}
}

// TestPromoteToSellerOnlyPromotesBuyers: an ADMIN keeps the role.
func TestPromoteToSellerOnlyPromotesBuyers(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := time.Now().UnixNano()
	for _, tc := range []struct{ role, want string }{
		{"BUYER", "SELLER"},
		{"ADMIN", "ADMIN"},
		{"SELLER", "SELLER"},
	} {
		t.Run(tc.role, func(t *testing.T) {
			u, err := s.CreateUser(ctx, fmt.Sprintf("promote-%s-%d@example.test", tc.role, suffix), "x", "p")
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _, _ = s.RawDB().Exec(ctx, `DELETE FROM users WHERE id = $1`, u.ID) }()
			if _, err := s.RawDB().Exec(ctx, `UPDATE users SET role = $2 WHERE id = $1`, u.ID, tc.role); err != nil {
				t.Fatal(err)
			}
			if err := s.PromoteToSeller(ctx, u.ID); err != nil {
				t.Fatal(err)
			}
			got, err := s.UserByID(ctx, u.ID)
			if err != nil {
				t.Fatal(err)
			}
			if got.Role != tc.want {
				t.Errorf("role = %s, want %s", got.Role, tc.want)
			}
		})
	}
}
