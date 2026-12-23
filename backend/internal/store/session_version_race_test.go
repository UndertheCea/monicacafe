package store_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

func tokenVersionOf(t *testing.T, s *store.Store, userID string) int {
	t.Helper()
	st, err := s.UserTokenState(context.Background(), userID)
	if err != nil {
		t.Fatal(err)
	}
	return st.Version
}

func passwordHashOf(t *testing.T, s *store.Store, userID string) string {
	t.Helper()
	u, err := s.UserByID(context.Background(), userID)
	if err != nil {
		t.Fatal(err)
	}
	return u.PasswordHash
}

// TestChangePasswordAndDeleteNeedTheCheckedVersion (#888): a password change
// or account deletion authorised against the old password (the version read
// before bcrypt) is refused once the account's sessions moved on meanwhile.
func TestChangePasswordAndDeleteNeedTheCheckedVersion(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	n := 0
	newUser := func(t *testing.T, name string) *store.User {
		n++
		u, err := s.CreateUser(ctx, fmt.Sprintf("%s%d-%s@example.test", name, n, suffix), "old-hash", name)
		if err != nil {
			t.Fatal(err)
		}
		return u
	}
	moves := []struct {
		name string
		move func(u *store.User)
	}{
		{"sign out everywhere", func(u *store.User) {
			if err := s.RevokeUserRefreshTokens(ctx, u.ID); err != nil {
				t.Fatal(err)
			}
		}},
		{"another password change", func(u *store.User) {
			if _, err := s.ChangePassword(ctx, u.ID, u.TokenVersion, "winner-hash"); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, m := range moves {
		t.Run("change after "+m.name, func(t *testing.T) {
			u := newUser(t, "cpv")
			m.move(u)
			before := passwordHashOf(t, s, u.ID)
			if _, err := s.ChangePassword(ctx, u.ID, u.TokenVersion, "late-hash"); !errors.Is(err, store.ErrStaleSession) {
				t.Fatalf("ChangePassword at the old version: %v, want ErrStaleSession", err)
			}
			if got := passwordHashOf(t, s, u.ID); got != before {
				t.Fatalf("password hash = %q, want it left at %q", got, before)
			}
		})
		t.Run("delete after "+m.name, func(t *testing.T) {
			u := newUser(t, "delv")
			m.move(u)
			if err := s.DeleteUser(ctx, u.ID, u.TokenVersion); !errors.Is(err, store.ErrStaleSession) {
				t.Fatalf("DeleteUser at the old version: %v, want ErrStaleSession", err)
			}
			if _, err := s.UserByID(ctx, u.ID); err != nil {
				t.Fatalf("account gone after a refused delete: %v", err)
			}
		})
	}
	t.Run("current version", func(t *testing.T) {
		u := newUser(t, "cpok")
		v, err := s.ChangePassword(ctx, u.ID, u.TokenVersion, "new-hash")
		if err != nil {
			t.Fatal(err)
		}
		if v != u.TokenVersion+1 || tokenVersionOf(t, s, u.ID) != v {
			t.Fatalf("returned version %d, stored %d, want %d", v, tokenVersionOf(t, s, u.ID), u.TokenVersion+1)
		}
		if passwordHashOf(t, s, u.ID) != "new-hash" {
			t.Fatal("password not changed")
		}
		if err := s.DeleteUser(ctx, u.ID, v); err != nil {
			t.Fatal(err)
		}
		if _, err := s.ChangePassword(ctx, u.ID, v, "x"); !errors.Is(err, store.ErrNotFound) {
			t.Fatalf("ChangePassword on a deleted account: %v, want ErrNotFound", err)
		}
	})
}

// TestLogoutWaitsForRotation (#889): a logout of a token being rotated waits
// for the rotation and revokes its successor too.
func TestLogoutWaitsForRotation(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	exp := time.Now().Add(time.Hour)
	u, err := s.CreateUser(ctx, "lorace-"+suffix+"@example.test", "x", "lorace")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SaveRefreshToken(ctx, u.ID, "lo-old-"+suffix, exp); err != nil {
		t.Fatal(err)
	}
	rotated := make(chan struct{})
	release := make(chan struct{})
	rotateDone := make(chan error, 1)
	go func() {
		rotateDone <- s.InTx(ctx, func(tx *store.Store) error {
			_, err := tx.RotateRefreshToken(ctx, "lo-old-"+suffix, u.ID, "lo-new-"+suffix, exp, time.Second)
			close(rotated)
			if err != nil {
				return err
			}
			<-release
			return nil
		})
	}()
	<-rotated
	logoutDone := make(chan error, 1)
	go func() {
		_, err := s.RevokeRefreshToken(ctx, "lo-old-"+suffix, u.ID)
		logoutDone <- err
	}()
	time.Sleep(300 * time.Millisecond)
	close(release)
	if err := <-rotateDone; err != nil {
		t.Fatal(err)
	}
	if err := <-logoutDone; err != nil {
		t.Fatal(err)
	}
	var active int
	if err := s.QueryRowForTest(ctx, `SELECT count(*) FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL`, u.ID).Scan(&active); err != nil {
		t.Fatal(err)
	}
	if active != 0 {
		t.Errorf("%d refresh tokens still active after logging out, want 0", active)
	}
}
