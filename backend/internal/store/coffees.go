package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode"

	"github.com/underthecea/monicacafe/backend/internal/search"
	"golang.org/x/text/unicode/norm"
)

const coffeeColumns = `c.id, c.shop_id, c.name, c.slug, c.description, c.origin_country_id, c.variety_id,
	c.processing_method_id, c.roast_level, c.flavor_notes, c.image_urls, c.is_published, c.created_at, c.updated_at,
	c.producer, c.region, c.altitude_min_m, c.altitude_max_m, c.brew_method, c.harvest_year,
	c.shop_id IN (` + suspendedShopIDs + `) AS shop_suspended, c.removed_at`

// suspendedShopIDs lists the shops an admin took off the site (#224). Their
// coffees drop out of every public query, published or not.
const suspendedShopIDs = `SELECT id FROM shops WHERE suspended_at IS NOT NULL`

// publicCoffee is the condition for a coffee anyone may see: published, not
// archived (#278), in a shop that isn't suspended. Use it with the coffees table aliased as c.
const publicCoffee = `(c.is_published AND c.archived_at IS NULL AND c.shop_id NOT IN (` + suspendedShopIDs + `))`

func scanCoffee(row interface{ Scan(...any) error }) (*Coffee, error) {
	var c Coffee
	if err := row.Scan(&c.ID, &c.ShopID, &c.Name, &c.Slug, &c.Description, &c.OriginCountryID,
		&c.VarietyID, &c.ProcessingMethodID, &c.RoastLevel, &c.FlavorNotes, &c.ImageURLs,
		&c.IsPublished, &c.CreatedAt, &c.UpdatedAt,
		&c.Producer, &c.Region, &c.AltitudeMinM, &c.AltitudeMaxM, &c.BrewMethod, &c.HarvestYear,
		&c.ShopSuspended, &c.RemovedAt); err != nil {
		return nil, mapErr(err)
	}
	if c.FlavorNotes == nil {
		c.FlavorNotes = []string{}
	}
	if c.ImageURLs == nil {
		c.ImageURLs = []string{}
	}
	return &c, nil
}

func collectCoffees(rows interface {
	Next() bool
	Scan(...any) error
	Err() error
	Close()
}) ([]*Coffee, error) {
	defer rows.Close()
	var out []*Coffee
	for rows.Next() {
		c, err := scanCoffee(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, mapErr(rows.Err())
}

// CoffeeByID fetches a coffee regardless of publication state. Archived
// coffees (#278) are ErrNotFound.
func (s *Store) CoffeeByID(ctx context.Context, id string) (*Coffee, error) {
	return scanCoffee(s.db.QueryRow(ctx, `SELECT `+coffeeColumns+` FROM coffees c WHERE c.id = $1 AND c.archived_at IS NULL`, id))
}

// CoffeesByIDs batch-loads coffees (drafts included; callers check
// visibility). Missing and archived IDs are absent from the map.
func (s *Store) CoffeesByIDs(ctx context.Context, ids []string) (map[string]*Coffee, error) {
	rows, err := s.db.Query(ctx, `SELECT `+coffeeColumns+` FROM coffees c WHERE c.id = ANY($1::uuid[]) AND c.archived_at IS NULL`, ids)
	if err != nil {
		return nil, mapErr(err)
	}
	cs, err := collectCoffees(rows)
	if err != nil {
		return nil, err
	}
	out := make(map[string]*Coffee, len(cs))
	for _, c := range cs {
		out[c.ID] = c
	}
	return out, nil
}

// CoffeeFilter narrows a coffee listing. Nil fields are ignored.
type CoffeeFilter struct {
	ShopID             *string
	OriginCountryID    *string
	VarietyID          *string
	ProcessingMethodID *string
	RoastLevel         *string
	FlavorNote         *string
	// SearchTerms: every term must appear (case-insensitive substring) in the
	// coffee's name, description, a flavor note, its producer, region or
	// harvest year, its shop's name, or its origin / variety / process names. Terms are matched
	// literally; each also matches through its synonyms (search.Expand, #269).
	SearchTerms []string
	MinPriceTWD *int64
	MaxPriceTWD *int64
	// InStock keeps only coffees with an available variant that has stock;
	// SoldOut keeps only those without one (the shop page's archive, #163).
	// Setting both matches nothing.
	InStock bool
	SoldOut bool
	// BrewMethods keeps coffees whose brew_method is any of these (nil = all).
	BrewMethods []string
	// MinHarvestYear keeps coffees harvested in this year or later; a coffee
	// without a harvest year never matches.
	MinHarvestYear *int
	// MinAltitudeM keeps coffees whose top growing altitude (the max, or the
	// single height) is at least this; a coffee without one never matches.
	MinAltitudeM *int
	// IncludeUnpublished also returns drafts; only set for the owning seller.
	IncludeUnpublished bool

	// searchIDs, set by ListCoffees (resolveSearch), holds each search word's
	// matching shop / origin / variety / process ids; nil entries use searchCond.
	searchIDs []*searchIDs
}

func (f CoffeeFilter) where() (string, []any) {
	var (
		conds []string
		args  []any
	)
	add := func(cond string, v any) {
		args = append(args, v)
		conds = append(conds, fmt.Sprintf(cond, len(args)))
	}
	if !f.IncludeUnpublished {
		conds = append(conds, publicCoffee)
	} else {
		conds = append(conds, "c.archived_at IS NULL")
	}
	if f.ShopID != nil {
		add("c.shop_id = $%d", *f.ShopID)
	}
	if f.OriginCountryID != nil {
		add("c.origin_country_id = $%d", *f.OriginCountryID)
	}
	if f.VarietyID != nil {
		add("c.variety_id = $%d", *f.VarietyID)
	}
	if f.ProcessingMethodID != nil {
		add("c.processing_method_id = $%d", *f.ProcessingMethodID)
	}
	if f.RoastLevel != nil {
		add("c.roast_level = $%d::roast_level", *f.RoastLevel)
	}
	if f.FlavorNote != nil {
		// Case-insensitive exact match on any flavor note, written so the GIN index
		// idx_coffees_flavor_notes_lower (032) answers it (#809): an EXISTS over
		// unnest() walked every public coffee for a rare note.
		add("coffee_notes_lower(c.flavor_notes) @> ARRAY[lower($%d::text)]", *f.FlavorNote)
	}
	for i, term := range f.SearchTerms {
		switch {
		case strings.ContainsRune(term, searchSeparator):
			conds = append(conds, "false")
		case i < len(f.searchIDs) && f.searchIDs[i] != nil:
			ids := f.searchIDs[i]
			args = append(args, searchPatterns(term), ids[0], ids[1], ids[2], ids[3])
			n := len(args)
			conds = append(conds, fmt.Sprintf(indexedSearchCond, n-4, n-3, n-2, n-1, n))
		default:
			add(searchCond, searchPatterns(term))
		}
	}
	if f.MinPriceTWD != nil || f.MaxPriceTWD != nil {
		// A coffee matches when at least one in-stock, available variant is within range.
		var priceConds []string
		if f.MinPriceTWD != nil {
			args = append(args, *f.MinPriceTWD)
			priceConds = append(priceConds, fmt.Sprintf("v.price_twd >= $%d", len(args)))
		}
		if f.MaxPriceTWD != nil {
			args = append(args, *f.MaxPriceTWD)
			priceConds = append(priceConds, fmt.Sprintf("v.price_twd <= $%d", len(args)))
		}
		conds = append(conds, "EXISTS (SELECT 1 FROM variants v WHERE v.coffee_id = c.id AND "+buyableVariant+" AND "+
			strings.Join(priceConds, " AND ")+")")
	}
	if len(f.BrewMethods) > 0 {
		add("c.brew_method = ANY($%d)", f.BrewMethods)
	}
	if f.MinHarvestYear != nil {
		add("c.harvest_year >= $%d", *f.MinHarvestYear)
	}
	if f.MinAltitudeM != nil {
		add("COALESCE(c.altitude_max_m, c.altitude_min_m) >= $%d", *f.MinAltitudeM)
	}
	if f.InStock {
		conds = append(conds, buyableCond)
	}
	if f.SoldOut {
		conds = append(conds, "NOT "+buyableCond)
	}
	if len(conds) == 0 {
		return "", args
	}
	return " WHERE " + strings.Join(conds, " AND "), args
}

// buyableVariant: what a cart accepts (graph.MinCartPriceTWD): available, in
// stock and at least NT$1. NT$0 rows written before #358 are never buyable, so
// the catalogue doesn't call them in stock or sort them first by price.
const buyableVariant = "v.is_available AND v.stock > 0 AND v.price_twd >= 1"

// buyableCond: the coffee has at least one buyable variant.
const buyableCond = "EXISTS (SELECT 1 FROM variants v WHERE v.coffee_id = c.id AND " + buyableVariant + ")"

// searchText is a coffee's own searchable text in one value: name, description,
// producer, region, harvest year and flavour notes, joined by U+001F
// (migration 033). Calling the indexed expression lets the pg_trgm index
// idx_coffees_search_text answer a word (#691).
const searchText = `coffee_search_text(c.name, c.description, c.producer, c.region, c.harvest_year, c.flavor_notes)`

// searchCond matches one search word against every text a buyer might type:
// names in both languages, notes, provenance, the shop. $N is an array of
// LIKE patterns, the word and its synonyms (search.Expand, #269); any of them
// matching is enough. The shop / origin / variety / process names are looked
// up as init plans, which the planner can't size, so this form filters the
// public coffees row by row (~150 ms at 80k coffees). It serves words the
// trigram index can't narrow (trigramSearchable); the others use
// indexedSearchCond.
const searchCond = `(` + searchText + ` ILIKE ANY($%[1]d)
		OR c.shop_id = ANY(ARRAY(SELECT s.id FROM shops s WHERE s.name ILIKE ANY($%[1]d)))
		OR c.origin_country_id = ANY(ARRAY(SELECT o.id FROM origin_countries o WHERE o.name_en ILIKE ANY($%[1]d) OR o.name_zh ILIKE ANY($%[1]d)))
		OR c.variety_id = ANY(ARRAY(SELECT cv.id FROM coffee_varieties cv WHERE cv.name ILIKE ANY($%[1]d)))
		OR c.processing_method_id = ANY(ARRAY(SELECT pm.id FROM processing_methods pm WHERE pm.name_en ILIKE ANY($%[1]d) OR pm.name_zh ILIKE ANY($%[1]d))))`

// indexedSearchCond is searchCond with the four name lookups already done
// (searchLookup): with plain id arrays the planner sees how few rows each
// branch holds and ORs five index scans, ~1 ms for a selective word. Args:
// patterns, then shop / origin / variety / process ids.
const indexedSearchCond = `(` + searchText + ` ILIKE ANY($%d) OR c.shop_id = ANY($%d::uuid[])
		OR c.origin_country_id = ANY($%d::uuid[]) OR c.variety_id = ANY($%d::uuid[])
		OR c.processing_method_id = ANY($%d::uuid[]))`

// searchLookup finds, for one word's patterns, the ids of the shops, origins,
// varieties and processes whose names match (the same tests as searchCond).
const searchLookup = `SELECT
		ARRAY(SELECT s.id::text FROM shops s WHERE s.name ILIKE ANY($1)),
		ARRAY(SELECT o.id::text FROM origin_countries o WHERE o.name_en ILIKE ANY($1) OR o.name_zh ILIKE ANY($1)),
		ARRAY(SELECT cv.id::text FROM coffee_varieties cv WHERE cv.name ILIKE ANY($1)),
		ARRAY(SELECT pm.id::text FROM processing_methods pm WHERE pm.name_en ILIKE ANY($1) OR pm.name_zh ILIKE ANY($1))`

// searchIDs holds searchLookup's answer for one word.
type searchIDs [4][]string

// searchProbe counts, up to searchIndexCap, the coffees whose own text a
// word's patterns match, through the trigram index.
const searchProbe = `SELECT count(*) FROM (SELECT 1 FROM coffees c WHERE ` + searchText + ` ILIKE ANY($1) LIMIT $2) x`

// searchIndexCap: a word matching this many coffees' text is searched with
// searchCond. Postgres keeps no statistics for values as wide as
// coffee_search_text (descriptions run to thousands of bytes), so it guesses
// every word is rare and always picks the index. For a broad word that means
// fetching and rechecking most of the table on one core (~400 ms for 72k
// matches at 80k coffees, ~1.2 s when ANDed with a second word) where the
// parallel filter takes ~150 ms. Index and filter cost about the same at
// ~15k matches; the probe itself stays under ~15 ms.
var searchIndexCap = 5000

// resolveSearch prepares indexedSearchCond for every word the trigram index
// narrows (trigramSearchable, under searchIndexCap matches); the others stay
// nil and use searchCond.
func resolveSearch(ctx context.Context, db DB, terms []string) ([]*searchIDs, error) {
	var out []*searchIDs
	for i, term := range terms {
		if !trigramSearchable(term) || strings.ContainsRune(term, searchSeparator) {
			continue
		}
		patterns := searchPatterns(term)
		var n int
		if err := db.QueryRow(ctx, searchProbe, patterns, searchIndexCap).Scan(&n); err != nil {
			return nil, mapErr(err)
		}
		if n >= searchIndexCap {
			continue
		}
		if out == nil {
			out = make([]*searchIDs, len(terms))
		}
		var ids searchIDs
		if err := db.QueryRow(ctx, searchLookup, patterns).Scan(&ids[0], &ids[1], &ids[2], &ids[3]); err != nil {
			return nil, mapErr(err)
		}
		out[i] = &ids
	}
	return out, nil
}

// trigramSearchable reports whether the trigram index can narrow a word: every
// alternative (the word and its synonyms, in each spelling) needs a run of at least three
// letters or digits, because pg_trgm takes no trigram from a shorter run, and
// one pattern without trigrams makes the index read every entry (~800 ms at
// 80k coffees, worse than filtering). Short words ("ab", 水洗) use searchCond,
// and so do words with a two-character synonym (Kenya ↔ 肯亞, Huila ↔ 薇拉).
func trigramSearchable(term string) bool {
	for _, a := range searchAlternatives(term) {
		for _, alt := range search.Spellings(a) {
			if !hasTrigramRun(alt) {
				return false
			}
		}
	}
	return true
}

// hasTrigramRun reports whether s has three letters or digits in a row.
func hasTrigramRun(s string) bool {
	run := 0
	for _, r := range s {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			if run++; run >= 3 {
				return true
			}
		} else {
			run = 0
		}
	}
	return false
}

// searchSeparator joins the fields in coffee_search_text. Stored text never
// holds it (control characters are refused), so a word containing it matches
// no single field; it gets no condition that could match across two.
const searchSeparator = '\x1f'

// searchPatterns returns the LIKE patterns for one search word: the word and
// its synonyms, each matched as a literal substring in each of its spellings
// (search.Spellings: folded, full-width punctuation #861, as typed #1082).
func searchPatterns(word string) []string {
	var out []string
	for _, a := range searchAlternatives(word) {
		out = append(out, LikePatterns(a)...)
	}
	return out
}

// searchAlternatives is search.Expand of the word's NFKC fold, so synonyms are
// found as before (#521), with the word as typed in the first place: its
// spellings include the fold and keep a compatibility character such as ℃ (#1082).
func searchAlternatives(word string) []string {
	alts := search.Expand(norm.NFKC.String(word))
	alts[0] = word
	return alts
}

// LikePatterns is LikePattern for each spelling of a search term
// (search.Spellings): the search word may be written with full-width letters,
// ASCII punctuation or a compatibility character, the stored text as the
// seller typed it (#521, #861, #1082).
func LikePatterns(term string) []string {
	sp := search.Spellings(term)
	out := make([]string, len(sp))
	for i, s := range sp {
		out[i] = LikePattern(s)
	}
	return out
}

// LikePattern turns a search term into a LIKE pattern that matches it as a
// literal substring: the wildcards % and _ and the escape character \ are
// escaped (Postgres' default LIKE escape is a backslash).
func LikePattern(term string) string {
	return "%" + likeEscaper.Replace(term) + "%"
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// CoffeeSort orders a coffee listing. The zero value is SortNewest.
type CoffeeSort string

const (
	SortNewest        CoffeeSort = ""
	SortPriceAsc      CoffeeSort = "PRICE_ASC"
	SortPriceDesc     CoffeeSort = "PRICE_DESC"
	SortMostDiscussed CoffeeSort = "MOST_DISCUSSED"
	SortMostSaved     CoffeeSort = "MOST_SAVED"
	// SortShopOrder is the seller's lineup (coffees.shop_position, #161);
	// only meaningful within one shop.
	SortShopOrder CoffeeSort = "SHOP_ORDER"
)

// The price sorts read coffees.from_price (migration 038, #815): the lowest
// price among a coffee's buyable options (buyableVariant, what the card shows
// as "from NT$…"), NULL when it's sold out. A deferred trigger on variants
// keeps it, writing the coffee only when a sale, restock or edit changes that
// minimum; on public coffees each direction is a partial index, so the first
// page is an index scan instead of a join over every option.

// The popular sorts read counters kept by triggers (migration 036, #811):
// coffees.comment_count / save_count count comments and saves by accounts
// that aren't suspended, as CommentCountsByCoffeeIDs / SaveCountsByCoffeeIDs
// do (#327). On public coffees their order is a partial index, so the first
// page is an index scan instead of an aggregate over the whole table.

// orderBy returns a sort's ORDER BY list. Every order ends on
// newest-then-id so offset paging is stable; sold-out coffees go last in both
// price directions. Unknown values sort newest first.
func (s CoffeeSort) orderBy() string {
	const tail = "c.created_at DESC, c.id"
	switch s {
	case SortPriceAsc:
		return "c.from_price ASC NULLS LAST, " + tail
	case SortPriceDesc:
		return "c.from_price DESC NULLS LAST, " + tail
	case SortMostDiscussed:
		return "c.comment_count DESC, " + tail
	case SortMostSaved:
		return "c.save_count DESC, " + tail
	case SortShopOrder:
		return "c.shop_position, " + tail
	default:
		return tail
	}
}

// ListCoffees returns a page of coffees matching the filter in the given
// order, plus the total number of matches.
func (s *Store) ListCoffees(ctx context.Context, f CoffeeFilter, sort CoffeeSort, limit, offset int) ([]*Coffee, int, error) {
	var (
		total int
		out   []*Coffee
	)
	err := s.inSnapshot(ctx, func(db DB) error {
		ids, err := resolveSearch(ctx, db, f.SearchTerms)
		if err != nil {
			return err
		}
		f.searchIDs = ids
		where, args := f.where()
		n := len(args)
		if err := db.QueryRow(ctx, `SELECT count(*) FROM coffees c`+where, args...).Scan(&total); err != nil {
			return mapErr(err)
		}
		rows, err := db.Query(ctx, fmt.Sprintf(`SELECT %s FROM coffees c%s
		ORDER BY %s LIMIT $%d OFFSET $%d`, coffeeColumns, where, sort.orderBy(), n+1, n+2), append(args, limit, offset)...)
		if err != nil {
			return mapErr(err)
		}
		out, err = collectCoffees(rows)
		return err
	})
	if err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// PopularCoffees returns published coffees ranked by comment count (the
// counter of migration 036), then recency.
func (s *Store) PopularCoffees(ctx context.Context, limit int) ([]*Coffee, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+coffeeColumns+` FROM coffees c
		WHERE `+publicCoffee+`
		ORDER BY c.comment_count DESC, c.created_at DESC, c.id
		LIMIT $1`, limit)
	if err != nil {
		return nil, mapErr(err)
	}
	return collectCoffees(rows)
}

// Similarity weights for SimilarCoffees. A shared roast alone (one of four
// levels) is too common to count as similar, hence the minimum score. The
// same brew method only reorders coffees that already qualify: most coffees
// are filter roasts, so it can't make a coffee similar on its own.
const (
	similarOrigin   = 3
	similarProcess  = 2
	similarRoast    = 1
	similarMaxNotes = 3 // each shared flavour note scores 1, up to this many
	similarMinScore = 2
	similarBrew     = 1
)

// Candidates per group (same origin / process / note) that SimilarCoffees
// scores. A variable only so a test can cap it at a few coffees.
var similarCandidates = 200

// SimilarCoffees returns published coffees from other shops that resemble
// coffeeID: origin (3) + process (2) + roast (1) + shared flavour notes
// (case-insensitive, 1 each, at most 3). Coffees scoring below 2 are left
// out. In-stock coffees come first, then by score plus 1 for the same brew
// method, then newest.
//
// Only a capped candidate set is scored (#692, #812): the newest
// similarCandidates public coffees from other shops that share the origin,
// the newest that share the process, and the newest that share a lower-cased
// flavour note, each read in recency order from an index (migrations 032,
// 037). From the constants, origin (3) and process (2) each reach
// similarMinScore (2) alone, roast (1) alone doesn't, and a single shared note
// (1) only qualifies with a roast match or a second note, so every coffee
// that can qualify is in one of the three groups. The cap is what keeps a
// broad group (Ethiopia, washed, "jasmine") from being scored whole: at 60k
// coffees, 220 ms on every coffee page before, ~15 ms after. The cost is that
// an older coffee in a group of more than similarCandidates can be passed
// over for newer ones; it is still found from a group it shares that is
// smaller. Keep the groups in step with the constants. The groups filter with
// publicCoffee themselves, so a suspended shop's coffees can't fill a group
// and then all be dropped after the cap (#964). Each group breaks created_at
// ties by id, so rows seeded in one transaction are cut the same way on every
// request (#1067).
func (s *Store) SimilarCoffees(ctx context.Context, coffeeID string, limit int) ([]*Coffee, error) {
	rows, err := s.db.Query(ctx, `
		WITH src AS (
			SELECT shop_id, origin_country_id, processing_method_id, roast_level, brew_method,
				coffee_notes_lower(flavor_notes) AS notes
			FROM coffees WHERE id = $1
		), cand AS (
			-- LATERAL, so each group is an index scan for the source's own
			-- values in recency order that stops at the cap.
			SELECT g.id FROM src CROSS JOIN LATERAL (
				(SELECT c.id FROM coffees c WHERE c.origin_country_id = src.origin_country_id
					AND `+publicCoffee+` AND c.shop_id <> src.shop_id
					ORDER BY c.created_at DESC, c.id DESC LIMIT $9)
				UNION ALL (SELECT c.id FROM coffees c WHERE c.processing_method_id = src.processing_method_id
					AND `+publicCoffee+` AND c.shop_id <> src.shop_id
					ORDER BY c.created_at DESC, c.id DESC LIMIT $9)
				UNION ALL (SELECT c.id FROM coffees c WHERE coffee_notes_lower(c.flavor_notes) && src.notes
					AND `+publicCoffee+` AND c.shop_id <> src.shop_id
					ORDER BY c.created_at DESC, c.id DESC LIMIT $9)
			) g
		)
		SELECT `+coffeeColumns+`
		FROM coffees c
		CROSS JOIN src
		CROSS JOIN LATERAL (SELECT
			CASE WHEN c.origin_country_id = src.origin_country_id THEN $3::int ELSE 0 END
			+ CASE WHEN c.processing_method_id = src.processing_method_id THEN $4::int ELSE 0 END
			+ CASE WHEN c.roast_level = src.roast_level THEN $5::int ELSE 0 END
			+ LEAST($6::int, (SELECT count(DISTINCT lower(n)) FROM unnest(c.flavor_notes) n
				WHERE lower(n) = ANY(src.notes)))::int AS score) sc
		CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM variants v
			WHERE v.coffee_id = c.id AND `+buyableVariant+`) AS ok) st
		WHERE c.id IN (SELECT id FROM cand)
			AND sc.score >= $7
		ORDER BY st.ok DESC,
			sc.score + CASE WHEN c.brew_method = src.brew_method THEN $8::int ELSE 0 END DESC,
			c.created_at DESC, c.id
		LIMIT $2`, coffeeID, limit, similarOrigin, similarProcess, similarRoast, similarMaxNotes, similarMinScore,
		similarBrew, similarCandidates)
	if err != nil {
		return nil, mapErr(err)
	}
	return collectCoffees(rows)
}

// CreateCoffeeParams holds the fields for a new (unpublished) coffee listing.
type CreateCoffeeParams struct {
	ShopID             string
	Name               string
	Slug               string
	Description        string
	OriginCountryID    string
	VarietyID          *string
	ProcessingMethodID string
	RoastLevel         *string // nil = not given
	FlavorNotes        []string
	Producer           string
	Region             string
	AltitudeMinM       *int
	AltitudeMaxM       *int
	BrewMethod         *string
	HarvestYear        *int
}

// CreateCoffee inserts a draft coffee.
// CountShopCoffees counts a shop's coffees, drafts included, archived not.
func (s *Store) CountShopCoffees(ctx context.Context, shopID string) (int, error) {
	var n int
	err := s.db.QueryRow(ctx, `SELECT count(*) FROM coffees WHERE shop_id = $1 AND archived_at IS NULL`, shopID).Scan(&n)
	return n, mapErr(err)
}

// LockShopCoffeeCount locks the shop row (FOR NO KEY UPDATE) and counts its
// coffees like CountShopCoffees. Call it inside a transaction, before
// inserting, so two creates can't both see room for one more (#295). NO KEY
// UPDATE conflicts with itself, so creates still queue up, but not with a
// follow insert's KEY SHARE: FOR UPDATE here deadlocked against a follow whose
// counter trigger waited on LockShopForWrite's lock (#965).
func (s *Store) LockShopCoffeeCount(ctx context.Context, shopID string) (int, error) {
	// Two statements on purpose: under READ COMMITTED a count in the locking
	// statement would use the snapshot from before the wait, so it would miss
	// the coffee the previous lock holder just inserted.
	if _, err := s.db.Exec(ctx, `SELECT 1 FROM shops WHERE id = $1 FOR NO KEY UPDATE`, shopID); err != nil {
		return 0, mapErr(err)
	}
	return s.CountShopCoffees(ctx, shopID)
}

func (s *Store) CreateCoffee(ctx context.Context, p CreateCoffeeParams) (*Coffee, error) {
	if p.FlavorNotes == nil {
		p.FlavorNotes = []string{}
	}
	return scanCoffee(s.db.QueryRow(ctx, `
		WITH c AS (
			INSERT INTO coffees (shop_id, name, slug, description, origin_country_id, variety_id,
				processing_method_id, roast_level, flavor_notes, producer, region, altitude_min_m, altitude_max_m,
				brew_method, harvest_year)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8::roast_level, $9, $10, $11, $12, $13, $14, $15)
			RETURNING *
		)
		SELECT `+coffeeColumns+` FROM c`,
		p.ShopID, p.Name, p.Slug, p.Description, p.OriginCountryID, p.VarietyID,
		p.ProcessingMethodID, p.RoastLevel, p.FlavorNotes, p.Producer, p.Region, p.AltitudeMinM, p.AltitudeMaxM,
		p.BrewMethod, p.HarvestYear))
}

// DuplicateCoffee copies coffee srcID into a new draft in the same shop with
// the given name and slug: details (provenance included), flavour notes and every variant (grind,
// weight, price, stock, availability). Photos are not copied (their URLs are
// scoped to the source coffee) and neither are comments. Run it in a
// transaction so a half-copied coffee can't be left behind. An archived or
// taken-down source is ErrNotFound (#484).
func (s *Store) DuplicateCoffee(ctx context.Context, srcID, name, slug string) (*Coffee, error) {
	co, err := scanCoffee(s.db.QueryRow(ctx, `
		WITH c AS (
			INSERT INTO coffees (shop_id, name, slug, description, origin_country_id, variety_id,
				processing_method_id, roast_level, flavor_notes, producer, region, altitude_min_m, altitude_max_m,
				brew_method, harvest_year)
			SELECT shop_id, $2, $3, description, origin_country_id, variety_id,
				processing_method_id, roast_level, flavor_notes, producer, region, altitude_min_m, altitude_max_m,
				brew_method, harvest_year
			FROM coffees WHERE id = $1 AND archived_at IS NULL AND removed_at IS NULL
			RETURNING *
		)
		SELECT `+coffeeColumns+` FROM c`, srcID, name, slug))
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `
		INSERT INTO variants (coffee_id, grind, weight_g, price_twd, stock, is_available)
		SELECT $2, grind, weight_g, price_twd, stock, is_available
		FROM variants WHERE coffee_id = $1 AND archived_at IS NULL`, srcID, co.ID); err != nil {
		return nil, mapErr(err)
	}
	return co, nil
}

// UpdateCoffeeParams holds optional coffee fields; nil means "leave unchanged".
type UpdateCoffeeParams struct {
	Name               *string
	Description        *string
	OriginCountryID    *string
	VarietyID          *string
	ProcessingMethodID *string
	RoastLevel         *string
	ClearRoastLevel    bool     // true sets roast_level to NULL (RoastLevel must be nil)
	FlavorNotes        []string // nil = unchanged; empty slice clears
	ClearVariety       bool     // true sets variety_id to NULL (VarietyID must be nil)
	ImageURLs          []string // nil = unchanged; empty slice clears
	// ExpectedImageURLs, when not nil, is the gallery the seller last saw:
	// the update applies only if the row still has exactly it, otherwise
	// ErrImagesChanged, so a stale tab can't drop photos added elsewhere (#1098).
	ExpectedImageURLs []string
	Producer          *string // "" clears
	Region            *string // "" clears
	// SetAltitude replaces both altitude columns with AltitudeMinM /
	// AltitudeMaxM (nil = NULL); false leaves them unchanged.
	SetAltitude  bool
	AltitudeMinM *int
	AltitudeMaxM *int
	// SetBrewMethod replaces brew_method with BrewMethod (nil = NULL); false
	// leaves it unchanged.
	SetBrewMethod bool
	BrewMethod    *string
	// SetHarvestYear replaces harvest_year with HarvestYear (nil = NULL);
	// false leaves it unchanged.
	SetHarvestYear bool
	HarvestYear    *int
}

// UpdateCoffee applies a partial update. An archived coffee is gone
// (ErrNotFound), so an edit racing deleteCoffee doesn't land on it (#472).
func (s *Store) UpdateCoffee(ctx context.Context, id string, p UpdateCoffeeParams) (*Coffee, error) {
	// A nil ExpectedImageURLs is SQL NULL (no check); an empty one is '{}'.
	var expected any
	if p.ExpectedImageURLs != nil {
		expected = p.ExpectedImageURLs
	}
	co, err := scanCoffee(s.db.QueryRow(ctx, `
		WITH c AS (
			UPDATE coffees SET
				name                 = COALESCE($2, name),
				description          = COALESCE($3, description),
				origin_country_id    = COALESCE($4, origin_country_id),
				variety_id           = CASE WHEN $9 THEN NULL ELSE COALESCE($5, variety_id) END,
				processing_method_id = COALESCE($6, processing_method_id),
				roast_level          = CASE WHEN $20 THEN NULL ELSE COALESCE($7::roast_level, roast_level) END,
				flavor_notes         = COALESCE($8, flavor_notes),
				image_urls           = COALESCE($10, image_urls),
				producer             = COALESCE($11, producer),
				region               = COALESCE($12, region),
				altitude_min_m       = CASE WHEN $13 THEN $14 ELSE altitude_min_m END,
				altitude_max_m       = CASE WHEN $13 THEN $15 ELSE altitude_max_m END,
				brew_method          = CASE WHEN $16 THEN $17 ELSE brew_method END,
				harvest_year         = CASE WHEN $18 THEN $19::int ELSE harvest_year END
			WHERE id = $1 AND archived_at IS NULL AND ($21::text[] IS NULL OR image_urls = $21::text[])
			RETURNING *
		)
		SELECT `+coffeeColumns+` FROM c`,
		id, p.Name, p.Description, p.OriginCountryID, p.VarietyID, p.ProcessingMethodID,
		p.RoastLevel, p.FlavorNotes, p.ClearVariety, p.ImageURLs,
		p.Producer, p.Region, p.SetAltitude, p.AltitudeMinM, p.AltitudeMaxM, p.SetBrewMethod, p.BrewMethod, p.SetHarvestYear, p.HarvestYear,
		p.ClearRoastLevel, expected))
	if errors.Is(err, ErrNotFound) && expected != nil {
		// Missing, or there with another gallery?
		var one int
		if s.db.QueryRow(ctx, `SELECT 1 FROM coffees WHERE id = $1 AND archived_at IS NULL`, id).Scan(&one) == nil {
			return nil, ErrImagesChanged
		}
	}
	return co, err
}

// SetCoffeePublished toggles a coffee's visibility.
func (s *Store) SetCoffeePublished(ctx context.Context, id string, published bool) (*Coffee, error) {
	return scanCoffee(s.db.QueryRow(ctx, `
		WITH c AS (UPDATE coffees SET is_published = $2 WHERE id = $1 AND archived_at IS NULL RETURNING *)
		SELECT `+coffeeColumns+` FROM c`, id, published))
}

// ShopCoffeeIDsForUpdate returns every coffee of a shop (drafts included) in
// its current lineup order and locks them for the rest of the transaction, so
// a reorder can't race with another reorder. Call it inside InTx.
func (s *Store) ShopCoffeeIDsForUpdate(ctx context.Context, shopID string) ([]string, error) {
	// Archived coffees (#278) are left out: the seller's list doesn't show
	// them, so a line-up that counted them could never match (#290).
	rows, err := s.db.Query(ctx, `SELECT id FROM coffees WHERE shop_id = $1 AND archived_at IS NULL
		ORDER BY shop_position, created_at DESC, id FOR UPDATE`, shopID)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, mapErr(err)
		}
		ids = append(ids, id)
	}
	return ids, mapErr(rows.Err())
}

// SetShopPositions numbers the shop's coffees 1..n in the order of ids. The
// caller checks that ids is exactly the shop's coffees (ShopCoffeeIDsForUpdate).
// Positions don't touch updated_at (migration 014): reordering isn't an edit.
func (s *Store) SetShopPositions(ctx context.Context, shopID string, ids []string) error {
	_, err := s.db.Exec(ctx, `
		UPDATE coffees c SET shop_position = o.pos
		FROM unnest($2::uuid[]) WITH ORDINALITY AS o(id, pos)
		WHERE c.id = o.id AND c.shop_id = $1 AND c.shop_position IS DISTINCT FROM o.pos`, shopID, ids)
	return mapErr(err)
}

// ─── Variants ─────────────────────────────────────────────────────────────────

// CreateVariantParams holds a new variant's fields.
type CreateVariantParams struct {
	Grind    string
	WeightG  int
	PriceTWD int64
	Stock    int
}

// CreateVariants inserts variants for a coffee.
func (s *Store) CreateVariants(ctx context.Context, coffeeID string, vs []CreateVariantParams) ([]*Variant, error) {
	out := make([]*Variant, 0, len(vs))
	for _, v := range vs {
		r, err := scanVariant(s.db.QueryRow(ctx, `
			INSERT INTO variants (coffee_id, grind, weight_g, price_twd, stock)
			VALUES ($1, $2::grind_option, $3, $4, $5)
			RETURNING `+variantColumns,
			coffeeID, v.Grind, v.WeightG, v.PriceTWD, v.Stock,
		))
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

// VariantsByCoffeeIDs batch-fetches live (not archived) variants grouped by
// coffee, ordered by weight then price.
func (s *Store) VariantsByCoffeeIDs(ctx context.Context, coffeeIDs []string) (map[string][]*Variant, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+variantColumns+`
		FROM variants WHERE coffee_id = ANY($1::uuid[]) AND archived_at IS NULL
		ORDER BY weight_g, price_twd, grind, id`, coffeeIDs)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	out := make(map[string][]*Variant, len(coffeeIDs))
	for rows.Next() {
		v, err := scanVariant(rows)
		if err != nil {
			return nil, err
		}
		out[v.CoffeeID] = append(out[v.CoffeeID], v)
	}
	return out, mapErr(rows.Err())
}

// CountVariants returns how many variants a coffee has.
func (s *Store) CountVariants(ctx context.Context, coffeeID string) (int, error) {
	var n int
	err := s.db.QueryRow(ctx, `SELECT count(*) FROM variants WHERE coffee_id = $1 AND archived_at IS NULL`, coffeeID).Scan(&n)
	return n, mapErr(err)
}

const variantColumns = `id, coffee_id, grind, weight_g, price_twd, stock, is_available, updated_at`

func scanVariant(row interface{ Scan(...any) error }) (*Variant, error) {
	var v Variant
	if err := row.Scan(&v.ID, &v.CoffeeID, &v.Grind, &v.WeightG, &v.PriceTWD, &v.Stock, &v.IsAvailable, &v.UpdatedAt); err != nil {
		return nil, mapErr(err)
	}
	return &v, nil
}

// VariantByID fetches one live variant; archived ones are ErrNotFound.
func (s *Store) VariantByID(ctx context.Context, id string) (*Variant, error) {
	return scanVariant(s.db.QueryRow(ctx, `SELECT `+variantColumns+` FROM variants WHERE id = $1 AND archived_at IS NULL`, id))
}

// DeleteCoffee removes a coffee; its variants and comments cascade (migration
// 001). When something still references one of its variants (an order line,
// Stage 2) the coffee and its variants are archived instead (#278).
// ErrNotFound if there is no live coffee with that id.
func (s *Store) DeleteCoffee(ctx context.Context, id string) (archived bool, err error) {
	return deleteOrArchive(ctx, s.db, `SELECT delete_or_archive_coffee($1)`, id)
}

func deleteOrArchive(ctx context.Context, db DB, q, id string) (bool, error) {
	var res *string
	if err := db.QueryRow(ctx, q, id).Scan(&res); err != nil {
		return false, mapErr(err)
	}
	if res == nil {
		return false, ErrNotFound
	}
	return *res == "archived", nil
}

// LockCoffee takes a row lock on a coffee for the rest of the transaction, so
// variant-count checks can't race with each other or with publishing. It
// returns whether the coffee is currently published. Call it inside InTx.
// ErrNotFound for a deleted or archived coffee (#453), so a write that raced
// an archive can't add options to it.
func (s *Store) LockCoffee(ctx context.Context, id string) (published bool, err error) {
	err = s.db.QueryRow(ctx, `SELECT is_published FROM coffees WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, id).Scan(&published)
	return published, mapErr(err)
}

// LockVariant takes a row lock on an option for the rest of the transaction.
// A write that changes an option after LockCoffee takes this first (#815): a
// checkout holds its options until commit and then locks their coffees for
// from_price (migration 038), so coffee-then-option would wait on it while it
// waits on the coffee. ErrNotFound if there is no such option.
func (s *Store) LockVariant(ctx context.Context, id string) error {
	var one int
	return mapErr(s.db.QueryRow(ctx, `SELECT 1 FROM variants WHERE id = $1 FOR UPDATE`, id).Scan(&one))
}

// AddVariant inserts one variant. A duplicate grind+weight for the same
// coffee returns ErrConflict (unique index from migration 004).
func (s *Store) AddVariant(ctx context.Context, coffeeID string, p CreateVariantParams) (*Variant, error) {
	return scanVariant(s.db.QueryRow(ctx, `
		INSERT INTO variants (coffee_id, grind, weight_g, price_twd, stock)
		VALUES ($1, $2::grind_option, $3, $4, $5)
		RETURNING `+variantColumns,
		coffeeID, p.Grind, p.WeightG, p.PriceTWD, p.Stock))
}

// UpdateVariantParams holds optional variant fields; nil means "leave unchanged".
type UpdateVariantParams struct {
	PriceTWD    *int64
	Stock       *int
	IsAvailable *bool
	// ExpectedStock, when set, is the stock the seller last saw. The update
	// applies only if the row still has it; otherwise ErrStockChanged, so an
	// absolute stock edit can't undo an order's decrement (#277).
	ExpectedStock *int
}

// UpdateVariant applies a partial update to a variant.
func (s *Store) UpdateVariant(ctx context.Context, id string, p UpdateVariantParams) (*Variant, error) {
	v, err := scanVariant(s.db.QueryRow(ctx, `
		UPDATE variants SET
			price_twd    = COALESCE($2, price_twd),
			stock        = COALESCE($3, stock),
			is_available = COALESCE($4, is_available)
		WHERE id = $1 AND archived_at IS NULL AND ($5::int IS NULL OR stock = $5)
		RETURNING `+variantColumns,
		id, p.PriceTWD, p.Stock, p.IsAvailable, p.ExpectedStock))
	if errors.Is(err, ErrNotFound) && p.ExpectedStock != nil {
		// Missing, or there with another stock?
		if _, lookErr := s.VariantByID(ctx, id); lookErr == nil {
			return nil, ErrStockChanged
		}
	}
	return v, err
}

// ReserveStock takes n units of a variant atomically: it succeeds only while
// the variant is live, available, priced at least NT$1 (a NT$0 row from before
// #358 reads sold out everywhere, #514) and has at least n left, and its coffee is
// one buyers can see (publicCoffee: published, not taken down or archived, shop
// not suspended, #326), so concurrent orders can never take more than exists
// and a cart read before a takedown can't buy afterwards. ErrInsufficientStock
// otherwise.
// Call it inside the order's transaction (InTx) so a failed checkout
// releases nothing it didn't take.
func (s *Store) ReserveStock(ctx context.Context, variantID string, n int) error {
	if n <= 0 || n > MaxHoldQuantity {
		return fmt.Errorf("store: reserve %d units", n)
	}
	tag, err := s.db.Exec(ctx, `
		UPDATE variants SET stock = stock - $2
		WHERE id = $1 AND archived_at IS NULL AND is_available AND price_twd >= 1 AND stock >= $2
		  AND EXISTS (SELECT 1 FROM coffees c WHERE c.id = variants.coffee_id AND `+publicCoffee+`)`, variantID, n)
	if err != nil {
		return mapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrInsufficientStock
	}
	return nil
}

// ReleaseStock gives n units back (a cancelled or expired order). It works
// on archived or unavailable variants too: the bags exist either way.
func (s *Store) ReleaseStock(ctx context.Context, variantID string, n int) error {
	if n <= 0 {
		return fmt.Errorf("store: release %d units", n)
	}
	tag, err := s.db.Exec(ctx, `UPDATE variants SET stock = stock + $2 WHERE id = $1`, variantID, n)
	if err != nil {
		return mapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteVariant removes a variant, or archives it (unavailable, hidden from
// every list) when something still references it (#278). ErrNotFound if there
// is no live variant with that id.
func (s *Store) DeleteVariant(ctx context.Context, id string) (archived bool, err error) {
	return deleteOrArchive(ctx, s.db, `SELECT delete_or_archive_variant($1)`, id)
}

// ArchiveVariant retires a variant without deleting it: it becomes unavailable
// and drops out of every list, but rows that reference it keep working.
func (s *Store) ArchiveVariant(ctx context.Context, id string) error {
	tag, err := s.db.Exec(ctx, `
		UPDATE variants SET archived_at = now(), is_available = false
		WHERE id = $1 AND archived_at IS NULL`, id)
	if err != nil {
		return mapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
