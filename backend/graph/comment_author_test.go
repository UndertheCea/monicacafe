package graph

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/underthecea/monicacafe/backend/graph/model"
	"github.com/underthecea/monicacafe/backend/internal/store"
)

// A comment whose author is gone by the time the user loader runs resolves to
// the stand-in author instead of an error that would null the coffee (#771).
func TestCommentUserDeletedAuthor(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping integration test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	r := &Resolver{Store: store.New(pool)}

	cases := []struct {
		name   string
		userID string
	}{
		{"never existed", "00000000-0000-4000-8000-000000000771"},
		{"another missing id", "00000000-0000-4000-8000-000000000772"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			u, err := (&commentResolver{r}).User(ctx, &model.Comment{ID: "c", UserID: tc.userID})
			if err != nil {
				t.Fatalf("want the stand-in author, got error %v", err)
			}
			if u.ID != tc.userID || u.DisplayName != "" || u.RoleValue != model.UserRoleBuyer {
				t.Fatalf("got %+v", u)
			}
		})
	}
}
