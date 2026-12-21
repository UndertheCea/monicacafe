package store_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/store"
)

// TestSetAdminRoleSuspended (#854): a grant never reaches a suspended
// account (a later reinstatement would hand it ADMIN silently); revoking and
// granting after reinstatement still work.
func TestSetAdminRoleSuspended(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())

	errRollback := errors.New("rollback")
	err := s.InTx(ctx, func(tx *store.Store) error {
		actor, err := tx.CreateUser(ctx, "grant-actor-"+suffix+"@example.test", "x", "actor")
		if err != nil {
			return err
		}
		email := "grant-target-" + suffix + "@example.test"
		u, err := tx.CreateUser(ctx, email, "x", "target")
		if err != nil {
			return err
		}
		steps := []struct {
			name     string
			do       func() error
			wantErr  error
			wantRole string
		}{
			{"suspend the buyer", func() error { return tx.SetUserSuspended(ctx, actor.ID, u.ID, true, "test") }, nil, "BUYER"},
			{"grant while suspended is refused", func() error { _, err := tx.SetAdminRole(ctx, email, true); return err }, store.ErrSuspended, "BUYER"},
			{"revoke while suspended is a no-op", func() error { _, err := tx.SetAdminRole(ctx, email, false); return err }, store.ErrNoChange, "BUYER"},
			{"unknown email is still not found", func() error { _, err := tx.SetAdminRole(ctx, "nobody-"+email, true); return err }, store.ErrNotFound, "BUYER"},
			{"reinstate", func() error { return tx.SetUserSuspended(ctx, actor.ID, u.ID, false, "test") }, nil, "BUYER"},
			{"grant after reinstating", func() error { _, err := tx.SetAdminRole(ctx, email, true); return err }, nil, "ADMIN"},
			{"grant again is a no-op", func() error { _, err := tx.SetAdminRole(ctx, email, true); return err }, store.ErrNoChange, "ADMIN"},
			{"suspending the admin is refused", func() error { return tx.SetUserSuspended(ctx, actor.ID, u.ID, true, "test") }, store.ErrIsAdmin, "ADMIN"},
			{"revoke", func() error { _, err := tx.SetAdminRole(ctx, email, false); return err }, nil, "BUYER"},
		}
		for _, st := range steps {
			if err := st.do(); !errors.Is(err, st.wantErr) {
				return fmt.Errorf("%s: err = %v, want %v", st.name, err, st.wantErr)
			}
			got, err := tx.UserByID(ctx, u.ID)
			if err != nil {
				return err
			}
			if string(got.Role) != st.wantRole {
				return fmt.Errorf("%s: role %s, want %s", st.name, got.Role, st.wantRole)
			}
		}
		return errRollback
	})
	if !errors.Is(err, errRollback) {
		t.Fatal(err)
	}
}
