package auth

import (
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
