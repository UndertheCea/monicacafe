// Package store is the PostgreSQL data-access layer for Moni Cafe.
//
// All SQL lives here; resolvers never build queries themselves. Methods return
// plain domain structs (see types.go) and the sentinel errors below so callers
// can map failures to API error codes without inspecting driver errors.
package store

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrNotFound is returned when a requested row does not exist.
	ErrNotFound = errors.New("store: not found")
	// ErrConflict is returned when a unique constraint is violated.
	ErrConflict = errors.New("store: conflict")
	// ErrInvalidReference is returned when a foreign key points at a missing row.
	ErrInvalidReference = errors.New("store: invalid reference")
	// ErrRefreshReuse is returned when a revoked refresh token is presented
	// again outside the rotation grace window (possible theft).
	ErrRefreshReuse = errors.New("store: refresh token reuse")
	// ErrOwnsShop is returned when deleting an account that owns a shop.
	ErrOwnsShop = errors.New("store: account owns a shop")
	// ErrStockChanged is returned when a stock edit carried the stock the
	// seller last saw and the row no longer has it (an order took some, #277).
	ErrStockChanged = errors.New("store: stock changed")
	// ErrImagesChanged: UpdateCoffeeParams.ExpectedImageURLs no longer
	// matches the stored gallery (#1098).
	ErrImagesChanged = errors.New("store: coffee images changed")
	// ErrInsufficientStock is returned when ReserveStock can't take n units:
	// too few left, the variant is unavailable, archived or missing.
	ErrInsufficientStock = errors.New("store: insufficient stock")
	// ErrIsAdmin is returned when suspending an account that holds the ADMIN
	// role: the role has to be revoked first (#485).
	ErrIsAdmin = errors.New("store: account is an admin")
	// ErrSuspended is returned when granting ADMIN to a suspended account:
	// it has to be reinstated first, so admins are never suspended (#854).
	ErrSuspended = errors.New("store: account is suspended")
	// ErrStaleSession is returned when a session is started for a token
	// version that sign-out-everywhere, a password change or a suspension has
	// since retired (#525).
	ErrStaleSession = errors.New("store: token version changed")
)

// DB is the subset of pgx used by the store; satisfied by *pgxpool.Pool and pgx.Tx.
type DB interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Store provides typed access to the database.
type Store struct {
	pool *pgxpool.Pool
	db   DB
}

// New wraps a connection pool.
func New(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool, db: pool}
}

// InTx runs fn inside a transaction. The Store passed to fn issues all of its
// queries on that transaction. The transaction is committed if fn returns nil.
//
// A transaction Postgres picks as a deadlock victim or fails a serialization
// check (40P01 / 40001) has already been rolled back, so the outermost InTx
// runs fn again in a fresh one, up to txAttempts in all (#953), instead of
// answering INTERNAL. fn must therefore be safe to re-run: it may only set its
// outputs (never append to them) and have no effect outside the database.
func (s *Store) InTx(ctx context.Context, fn func(tx *Store) error) error {
	if s.pool == nil {
		// Already inside a transaction: run inline. Only the outermost retries.
		return fn(s)
	}
	for attempt := 1; ; attempt++ {
		err := s.inTxOnce(ctx, fn)
		if !retryTx(err, attempt, ctx.Err()) {
			return err
		}
		t := time.NewTimer(txBackoff(attempt))
		select {
		case <-ctx.Done():
			t.Stop()
			return err
		case <-t.C:
		}
	}
}

// txAttempts is how many times InTx runs a transaction that keeps losing
// (a variable only so lock-order tests can turn retries off).
var txAttempts = 3

// retryTx reports whether a transaction that failed with err on this attempt
// should run again: only a deadlock or serialization failure, while attempts
// and the request's context last.
func retryTx(err error, attempt int, ctxErr error) bool {
	if err == nil || ctxErr != nil || attempt >= txAttempts {
		return false
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return false
	}
	return pgErr.Code == "40P01" || pgErr.Code == "40001"
}

// txBackoff is the pause before attempt+1: 5–15 ms, doubling, jittered so two
// losers don't collide again in step.
func txBackoff(attempt int) time.Duration {
	base := 5 * time.Millisecond << (attempt - 1)
	return base + rand.N(2*base)
}

func (s *Store) inTxOnce(ctx context.Context, fn func(tx *Store) error) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer rollback(ctx, tx)
	if err := fn(&Store{db: tx}); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit tx: %w", err)
	}
	return nil
}

// inSnapshot runs fn in a read-only REPEATABLE READ transaction, so every
// query in it sees the same snapshot (a listing's count and its page agree,
// #418). Inside a transaction already, fn runs on it.
func (s *Store) inSnapshot(ctx context.Context, fn func(db DB) error) error {
	if s.pool == nil {
		return fn(s.db)
	}
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return fmt.Errorf("begin snapshot: %w", err)
	}
	defer rollback(ctx, tx)
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// rollbackTimeout bounds a ROLLBACK sent after the request's context is gone.
const rollbackTimeout = 5 * time.Second

// rollback ends tx unless it was committed (pgx makes that a no-op). It runs
// on a context the request's cancellation can't stop (#739): a client that
// hung up mid-request cancels ctx, and a ROLLBACK on a cancelled context isn't
// sent, so pgx closes the connection and the pool dials a new one. If the
// connection is really broken (a query was interrupted), pgx closes it anyway.
func rollback(ctx context.Context, tx pgx.Tx) {
	rctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), rollbackTimeout)
	defer cancel()
	_ = tx.Rollback(rctx)
}

// mapErr converts driver errors into store sentinel errors.
func mapErr(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505": // unique_violation
			return &ConstraintError{Kind: ErrConflict, Constraint: pgErr.ConstraintName}
		case "23503": // foreign_key_violation
			return &ConstraintError{Kind: ErrInvalidReference, Constraint: pgErr.ConstraintName}
		case "22P02": // invalid_text_representation (e.g. malformed UUID)
			return ErrNotFound
		}
	}
	return err
}

// ConstraintError reports which database constraint rejected a write.
// errors.Is(err, ErrConflict) / errors.Is(err, ErrInvalidReference) match it.
type ConstraintError struct {
	Kind       error
	Constraint string
}

func (e *ConstraintError) Error() string { return fmt.Sprintf("%v (%s)", e.Kind, e.Constraint) }
func (e *ConstraintError) Unwrap() error { return e.Kind }

// ViolatedConstraint returns the constraint name behind a conflict or
// invalid-reference error, or "" if err is not a constraint error.
func ViolatedConstraint(err error) string {
	var ce *ConstraintError
	if errors.As(err, &ce) {
		return ce.Constraint
	}
	return ""
}
