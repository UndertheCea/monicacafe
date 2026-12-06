package middleware

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/underthecea/monicacafe/backend/internal/auth"
)

func TestAuthMiddleware(t *testing.T) {
	svc := auth.NewService("a-secret", "r-secret")
	access, err := svc.IssueAccessToken("user-1", "BUYER", 0)
	if err != nil {
		t.Fatal(err)
	}
	refresh, err := svc.IssueRefreshToken("user-1")
	if err != nil {
		t.Fatal(err)
	}
	expired := issueExpired(t)

	cases := []struct {
		name   string
		header string
		want   string // expected UserID, "" for anonymous
	}{
		{"no header", "", ""},
		{"Bearer valid", "Bearer " + access, "user-1"},
		{"bearer lower-case valid", "bearer " + access, "user-1"},
		{"Basic scheme", "Basic abc", ""},
		{"Basic scheme with a valid token", "Basic " + access, ""},
		{"Bearer alone", "Bearer", ""},
		{"Bearer garbage", "Bearer garbage", ""},
		{"expired access token", "Bearer " + expired, ""},
		{"refresh token", "Bearer " + refresh.Token, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			called := false
			var got *auth.Claims
			next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				called = true
				got = ClaimsFromContext(r.Context())
			})
			req := httptest.NewRequest(http.MethodPost, "/graphql", nil)
			if c.header != "" {
				req.Header.Set("Authorization", c.header)
			}
			rec := httptest.NewRecorder()
			Auth(svc)(next).ServeHTTP(rec, req)
			if !called {
				t.Fatal("next handler not called")
			}
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200", rec.Code)
			}
			if c.want == "" {
				if got != nil {
					t.Fatalf("claims = %+v, want nil", got)
				}
				return
			}
			if got == nil || got.UserID != c.want {
				t.Fatalf("claims = %+v, want user %q", got, c.want)
			}
		})
	}
}

func TestWithClaimsNilMakesAnonymous(t *testing.T) {
	ctx := WithClaims(context.Background(), &auth.Claims{UserID: "u"})
	if ClaimsFromContext(ctx) == nil {
		t.Fatal("claims not set")
	}
	if c := ClaimsFromContext(WithClaims(ctx, nil)); c != nil {
		t.Fatalf("claims = %+v, want nil", c)
	}
}

// issueExpired signs an otherwise valid access token that expired an hour
// ago. Package auth's clock is private, so it is built with the jwt library.
func issueExpired(t *testing.T) string {
	t.Helper()
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, auth.Claims{
		UserID: "user-1",
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    "monicacafe-api",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(-time.Hour)),
		},
	}).SignedString([]byte("a-secret"))
	if err != nil {
		t.Fatal(err)
	}
	return tok
}
