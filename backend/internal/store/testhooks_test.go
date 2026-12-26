package store

import "context"

// RawDB exposes the store's connection (or transaction) to the external
// store_test package, for tests that need SQL the store doesn't offer, such
// as a stand-in table for Stage 2 order lines (#278).
func (s *Store) RawDB() DB { return s.db }

// FromPriceNowForTest makes coffees.from_price (migration 038, #815) follow
// option writes at once inside the store's transaction, instead of at commit,
// so a test that rolls back can still read its own prices.
func (s *Store) FromPriceNowForTest(ctx context.Context) error {
	_, err := s.db.Exec(ctx, `SET CONSTRAINTS trg_variants_from_price_write, trg_variants_from_price_change IMMEDIATE`)
	return err
}

// FilteredSearchForTest makes ListCoffees search every word with searchCond
// (the row-by-row filter) instead of the trigram index (#691) until the
// returned function is called.
func FilteredSearchForTest() (restore func()) {
	prev := searchIndexCap
	searchIndexCap = 0
	return func() { searchIndexCap = prev }
}

// SimilarCandidatesForTest caps SimilarCoffees' candidate groups (#812) at n
// until the returned function is called.
func SimilarCandidatesForTest(n int) (restore func()) {
	prev := similarCandidates
	similarCandidates = n
	return func() { similarCandidates = prev }
}

// NoTxRetryForTest makes InTx run each transaction once (#953) until the
// returned function is called, so a lock-order test sees a deadlock instead of
// a retry that hides it.
func NoTxRetryForTest() (restore func()) {
	prev := txAttempts
	txAttempts = 1
	return func() { txAttempts = prev }
}
