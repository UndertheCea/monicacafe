package auth

import (
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// TestParseRefusesMalformedTokens (#687): every bad token differs from the
// accepted baseline in exactly one way, signed with the right secret where a
// signature exists, so each refusal is down to that one property.
func TestParseRefusesMalformedTokens(t *testing.T) {
	const accessSecret, refreshSecret = "a-secret", "r-secret"
	s := NewService(accessSecret, refreshSecret)
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	s.now = func() time.Time { return now }

	claims := func(mod func(*Claims)) Claims {
		c := Claims{
			UserID: "user-1",
			Role:   "BUYER",
			RegisteredClaims: jwt.RegisteredClaims{
				Issuer:    issuer,
				Subject:   "user-1",
				ID:        "jti-1",
				ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute)),
				IssuedAt:  jwt.NewNumericDate(now),
			},
		}
		if mod != nil {
			mod(&c)
		}
		return c
	}
	sign := func(m jwt.SigningMethod, key any, c Claims) string {
		tok, err := jwt.NewWithClaims(m, c).SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return tok
	}
	none := jwt.UnsafeAllowNoneSignatureType

	cases := []struct {
		name    string
		refresh bool
		token   string
		ok      bool
	}{
		{"access baseline", false, sign(jwt.SigningMethodHS256, []byte(accessSecret), claims(nil)), true},
		{"alg none", false, sign(jwt.SigningMethodNone, none, claims(nil)), false},
		{"HS512 with the right secret", false, sign(jwt.SigningMethodHS512, []byte(accessSecret), claims(nil)), false},
		{"no exp", false, sign(jwt.SigningMethodHS256, []byte(accessSecret), claims(func(c *Claims) { c.ExpiresAt = nil })), false},
		{"issuer other", false, sign(jwt.SigningMethodHS256, []byte(accessSecret), claims(func(c *Claims) { c.Issuer = "other" })), false},
		{"empty user id", false, sign(jwt.SigningMethodHS256, []byte(accessSecret), claims(func(c *Claims) { c.UserID = "" })), false},
		{"refresh baseline", true, sign(jwt.SigningMethodHS256, []byte(refreshSecret), claims(nil)), true},
		{"refresh without jti", true, sign(jwt.SigningMethodHS256, []byte(refreshSecret), claims(func(c *Claims) { c.ID = "" })), false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			parse := s.ParseAccessToken
			if c.refresh {
				parse = s.ParseRefreshToken
			}
			got, err := parse(c.token)
			if c.ok {
				if err != nil {
					t.Fatalf("baseline refused: %v", err)
				}
				if got.UserID != "user-1" {
					t.Fatalf("UserID = %q", got.UserID)
				}
				return
			}
			if err == nil {
				t.Fatalf("token accepted: %+v", got)
			}
		})
	}
}

// TestParseExpiryBoundary: there is no leeway, so one second either side of
// the service clock decides the outcome.
func TestParseExpiryBoundary(t *testing.T) {
	s := NewService("a-secret", "r-secret")
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	s.now = func() time.Time { return now }
	cases := []struct {
		name   string
		offset time.Duration
		ok     bool
	}{
		{"expired 1s ago", -time.Second, false},
		{"expires in 1s", time.Second, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, Claims{
				UserID: "user-1",
				RegisteredClaims: jwt.RegisteredClaims{
					Issuer:    issuer,
					ExpiresAt: jwt.NewNumericDate(now.Add(c.offset)),
				},
			}).SignedString([]byte("a-secret"))
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.ParseAccessToken(tok); (err == nil) != c.ok {
				t.Fatalf("accepted = %v, want %v (err %v)", err == nil, c.ok, err)
			}
		})
	}
}
