package store

// RawDB exposes the store's connection (or transaction) to the external
// store_test package, for tests that need SQL the store doesn't offer, such
// as a stand-in table for Stage 2 order lines (#278).
func (s *Store) RawDB() DB { return s.db }

// GroupedSortsForTest makes ListCoffees use the grouped sort joins (#690) for
// any number of matches until the returned function is called.
func GroupedSortsForTest() (restore func()) {
	count, price := groupedCountSortFrom, groupedPriceSortFrom
	groupedCountSortFrom, groupedPriceSortFrom = 0, 0
	return func() { groupedCountSortFrom, groupedPriceSortFrom = count, price }
}

// FilteredSearchForTest makes ListCoffees search every word with searchCond
// (the row-by-row filter) instead of the trigram index (#691) until the
// returned function is called.
func FilteredSearchForTest() (restore func()) {
	prev := searchIndexCap
	searchIndexCap = 0
	return func() { searchIndexCap = prev }
}
