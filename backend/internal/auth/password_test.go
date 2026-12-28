package auth

import (
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"
)

func TestDummyHashMatchesBcryptCost(t *testing.T) {
	cost, err := bcrypt.Cost(dummyHash)
	if err != nil {
		t.Fatal(err)
	}
	if cost != BcryptCost {
		t.Fatalf("dummyHash cost = %d, want %d", cost, BcryptCost)
	}
	EqualiseTiming("x") // must not panic
}

// bcrypt reads only 72 bytes; anything past them must not log in (#1006).
func TestCheckPasswordLength(t *testing.T) {
	pw72 := strings.Repeat("咖", 24) // 72 bytes
	h, err := bcrypt.GenerateFromPassword([]byte(pw72), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name string
		pw   string
		want bool
	}{
		{"exactly 72 bytes", pw72, true},
		{"72 bytes plus a suffix", pw72 + "anything-else", false},
		{"72 bytes plus one byte", pw72 + "x", false},
		{"71 bytes", pw72[:69] + "ab", false},
		{"wrong", "wrong-password", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := CheckPassword(string(h), c.pw); got != c.want {
				t.Fatalf("CheckPassword(%q) = %v, want %v", c.pw, got, c.want)
			}
		})
	}
}
