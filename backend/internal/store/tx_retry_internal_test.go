package store

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestRetryTx(t *testing.T) {
	deadlock := &pgconn.PgError{Code: "40P01"}
	cases := []struct {
		name    string
		err     error
		attempt int
		ctxErr  error
		want    bool
	}{
		{"success", nil, 1, nil, false},
		{"deadlock", deadlock, 1, nil, true},
		{"wrapped deadlock at commit", fmt.Errorf("commit tx: %w", deadlock), 2, nil, true},
		{"serialization failure", &pgconn.PgError{Code: "40001"}, 1, nil, true},
		{"last attempt", deadlock, txAttempts, nil, false},
		{"request gone", deadlock, 1, context.Canceled, false},
		{"unique violation", &pgconn.PgError{Code: "23505"}, 1, nil, false},
		{"statement timeout", &pgconn.PgError{Code: "57014"}, 1, nil, false},
		{"sentinel", ErrNoChange, 1, nil, false},
		{"plain error", errors.New("boom"), 1, nil, false},
	}
	for _, tc := range cases {
		if got := retryTx(tc.err, tc.attempt, tc.ctxErr); got != tc.want {
			t.Errorf("%s: retryTx = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestTxBackoff(t *testing.T) {
	for attempt := 1; attempt < txAttempts; attempt++ {
		base := 5 * time.Millisecond << (attempt - 1)
		for range 50 {
			if d := txBackoff(attempt); d < base || d >= 3*base {
				t.Fatalf("attempt %d: backoff %v outside [%v, %v)", attempt, d, base, 3*base)
			}
		}
	}
}
