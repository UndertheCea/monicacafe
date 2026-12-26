package store

import (
	"context"
	"fmt"
	"strings"
)

const shopColumns = `id, owner_id, slug, name, description, logo_url, banner_url, city, lat, lng, created_at, updated_at, suspended_at`

func scanShop(row interface{ Scan(...any) error }) (*Shop, error) {
	var sh Shop
	if err := row.Scan(&sh.ID, &sh.OwnerID, &sh.Slug, &sh.Name, &sh.Description,
		&sh.LogoURL, &sh.BannerURL, &sh.City, &sh.Lat, &sh.Lng, &sh.CreatedAt, &sh.UpdatedAt, &sh.SuspendedAt); err != nil {
		return nil, mapErr(err)
	}
	return &sh, nil
}

// CreateShopParams holds the fields required to open a shop.
type CreateShopParams struct {
	OwnerID     string
	Slug        string
	Name        string
	Description string
	City        string
}

// CreateShop inserts a shop. Returns ErrConflict if the slug is taken or the
// owner already has a shop (see ViolatedConstraint to tell them apart).
func (s *Store) CreateShop(ctx context.Context, p CreateShopParams) (*Shop, error) {
	return scanShop(s.db.QueryRow(ctx, `
		INSERT INTO shops (owner_id, slug, name, description, city)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING `+shopColumns, p.OwnerID, p.Slug, p.Name, p.Description, p.City))
}

// UpdateShopParams holds optional shop fields; nil means "leave unchanged".
type UpdateShopParams struct {
	Name        *string
	Description *string
	LogoURL     *string // "" clears
	BannerURL   *string // "" clears
	City        *string
	Lat         *float64 // set with Lng
	Lng         *float64
	// ClearLocation removes lat / lng (when Lat / Lng are nil).
	ClearLocation bool
}

// UpdateShop applies a partial update.
func (s *Store) UpdateShop(ctx context.Context, id string, p UpdateShopParams) (*Shop, error) {
	return scanShop(s.db.QueryRow(ctx, `
		UPDATE shops SET
			name        = COALESCE($2, name),
			description = COALESCE($3, description),
			logo_url    = CASE WHEN $4::text IS NULL THEN logo_url ELSE NULLIF($4, '') END,
			banner_url  = CASE WHEN $5::text IS NULL THEN banner_url ELSE NULLIF($5, '') END,
			city        = COALESCE($6, city),
			lat         = CASE WHEN $9 THEN NULL ELSE COALESCE($7, lat) END,
			lng         = CASE WHEN $9 THEN NULL ELSE COALESCE($8, lng) END
		WHERE id = $1
		RETURNING `+shopColumns,
		id, p.Name, p.Description, p.LogoURL, p.BannerURL, p.City, p.Lat, p.Lng, p.ClearLocation))
}

// LockShopForWrite locks the shop row for the rest of the transaction and
// reports whether it is suspended (#487). An owner write calls it first, so a
// suspension either commits before it (and is seen here) or waits for it.
// FOR NO KEY UPDATE conflicts with itself, so two writes on one shop queue up.
// It doesn't block a buyer's follow insert (key share), though the follow's
// counter trigger then waits for it to commit; so a later lock on the shop in
// the same transaction must be NO KEY UPDATE too, never FOR UPDATE, which
// would wait on that key share and deadlock (#965).
func (s *Store) LockShopForWrite(ctx context.Context, id string) (suspended bool, ownerID string, err error) {
	err = s.db.QueryRow(ctx, `SELECT suspended_at IS NOT NULL, owner_id FROM shops WHERE id = $1 FOR NO KEY UPDATE`,
		id).Scan(&suspended, &ownerID)
	return suspended, ownerID, mapErr(err)
}

// ShopByID fetches a shop by primary key.
func (s *Store) ShopByID(ctx context.Context, id string) (*Shop, error) {
	return scanShop(s.db.QueryRow(ctx, `SELECT `+shopColumns+` FROM shops WHERE id = $1`, id))
}

// ShopBySlug fetches a shop by its public slug.
func (s *Store) ShopBySlug(ctx context.Context, slug string) (*Shop, error) {
	return scanShop(s.db.QueryRow(ctx, `SELECT `+shopColumns+` FROM shops WHERE slug = $1`, slug))
}

// ShopByOwner fetches the shop owned by a user.
func (s *Store) ShopByOwner(ctx context.Context, ownerID string) (*Shop, error) {
	return scanShop(s.db.QueryRow(ctx, `SELECT `+shopColumns+` FROM shops WHERE owner_id = $1`, ownerID))
}

// ShopsByOwnerIDs batch-fetches shops keyed by owner ID (User.shop, #283).
func (s *Store) ShopsByOwnerIDs(ctx context.Context, ownerIDs []string) (map[string]*Shop, error) {
	rows, err := s.db.Query(ctx, `SELECT `+shopColumns+` FROM shops WHERE owner_id = ANY($1::uuid[])`, ownerIDs)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	out := make(map[string]*Shop, len(ownerIDs))
	for rows.Next() {
		sh, err := scanShop(rows)
		if err != nil {
			return nil, err
		}
		out[sh.OwnerID] = sh
	}
	return out, mapErr(rows.Err())
}

// ShopsByIDs batch-fetches shops keyed by ID.
func (s *Store) ShopsByIDs(ctx context.Context, ids []string) (map[string]*Shop, error) {
	rows, err := s.db.Query(ctx, `SELECT `+shopColumns+` FROM shops WHERE id = ANY($1::uuid[])`, ids)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	out := make(map[string]*Shop, len(ids))
	for rows.Next() {
		sh, err := scanShop(rows)
		if err != nil {
			return nil, err
		}
		out[sh.ID] = sh
	}
	return out, mapErr(rows.Err())
}

// ShopSort is a whitelisted shop-listing order ("" = newest first).
type ShopSort string

const (
	ShopSortNewest       ShopSort = ""
	ShopSortName         ShopSort = "NAME"
	ShopSortMostCoffees  ShopSort = "MOST_COFFEES"
	ShopSortMostFollowed ShopSort = "MOST_FOLLOWED"
)

// Published coffees per shop, the same number Shop.coffeeCount shows.
const shopCoffeeCountJoin = ` LEFT JOIN LATERAL (SELECT count(*) AS n FROM coffees c
		WHERE c.shop_id = s.id AND c.is_published) cn ON true`

// orderBy returns the extra join a sort needs and its ORDER BY list. Every
// order ends on newest-then-id so offset paging is stable. Unknown values sort
// newest first.
func (o ShopSort) orderBy() (join, order string) {
	const tail = "s.created_at DESC, s.id"
	switch o {
	case ShopSortName:
		// Stroke order for Chinese, Latin case-insensitive (#733, migration 034).
		return "", "s.name COLLATE zh_tw, " + tail
	case ShopSortMostCoffees:
		return shopCoffeeCountJoin, "cn.n DESC, " + tail
	case ShopSortMostFollowed:
		// shops.follower_count (migration 036, #811) counts follows by accounts
		// that aren't suspended, the number Shop.followerCount shows.
		return "", "s.follower_count DESC, " + tail
	default:
		return "", tail
	}
}

// ShopFilter narrows a shop listing. Zero values are ignored.
type ShopFilter struct {
	City *string
	// SearchTerms: every term must appear (case-insensitive substring) in the
	// shop's name or description. Terms are matched literally (and with their
	// punctuation full-width, #861). City is not
	// searched: filtering shops by city is an open owner decision (#50).
	SearchTerms []string
}

// hasPublishedCoffee keeps public listings to shops with something to show
// (#213): a shop appears on /shops, /map and the sitemap from its first
// published coffee, so creating empty shops can't flood them. The owner still
// reaches their own shop from the dashboard, and its page stays at its URL.
// A suspended shop (#224) is never listed.
const hasPublishedCoffee = `s.suspended_at IS NULL
	AND EXISTS (SELECT 1 FROM coffees c WHERE c.shop_id = s.id AND c.is_published)`

func (f ShopFilter) where() (string, []any) {
	var (
		conds = []string{hasPublishedCoffee}
		args  []any
	)
	if f.City != nil {
		args = append(args, *f.City)
		conds = append(conds, fmt.Sprintf("s.city = $%d", len(args)))
	}
	for _, term := range f.SearchTerms {
		args = append(args, LikePatterns(term))
		conds = append(conds, fmt.Sprintf("(s.name ILIKE ANY($%[1]d) OR s.description ILIKE ANY($%[1]d))", len(args)))
	}
	return " WHERE " + strings.Join(conds, " AND "), args
}

// ListShops returns a page of shops matching the filter in the given order,
// together with the total number of matching shops.
func (s *Store) ListShops(ctx context.Context, f ShopFilter, sort ShopSort, limit, offset int) ([]*Shop, int, error) {
	where, args := f.where()
	join, order := sort.orderBy()
	n := len(args)
	var (
		total int
		out   []*Shop
	)
	err := s.inSnapshot(ctx, func(db DB) error {
		if err := db.QueryRow(ctx, `SELECT count(*) FROM shops s`+where, args...).Scan(&total); err != nil {
			return mapErr(err)
		}
		rows, err := db.Query(ctx, fmt.Sprintf(`SELECT %s FROM shops s%s%s
		ORDER BY %s LIMIT $%d OFFSET $%d`, shopColumnsAs("s"), join, where, order, n+1, n+2), append(args, limit, offset)...)
		if err != nil {
			return mapErr(err)
		}
		defer rows.Close()
		for rows.Next() {
			sh, err := scanShop(rows)
			if err != nil {
				return err
			}
			out = append(out, sh)
		}
		return mapErr(rows.Err())
	})
	if err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// shopColumnsAs qualifies shopColumns with a table alias.
func shopColumnsAs(alias string) string {
	cols := strings.Split(shopColumns, ", ")
	for i, c := range cols {
		cols[i] = alias + "." + c
	}
	return strings.Join(cols, ", ")
}

// PublishedCoffeeCountsByShopIDs batch-counts published coffees per shop.
// Shops with none are absent from the map (callers treat that as zero);
// drafts are never counted, so the number is safe to show publicly.
func (s *Store) PublishedCoffeeCountsByShopIDs(ctx context.Context, shopIDs []string) (map[string]int, error) {
	rows, err := s.db.Query(ctx, `
		SELECT shop_id, count(*) FROM coffees
		WHERE shop_id = ANY($1::uuid[]) AND is_published
		GROUP BY shop_id`, shopIDs)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	out := make(map[string]int, len(shopIDs))
	for rows.Next() {
		var (
			id string
			n  int
		)
		if err := rows.Scan(&id, &n); err != nil {
			return nil, mapErr(err)
		}
		out[id] = n
	}
	return out, mapErr(rows.Err())
}

// ShopPin is the lightweight projection of a shop used by the map page.
type ShopPin struct {
	ID   string
	Slug string
	Name string
	City string
	Lat  *float64
	Lng  *float64
}

// MaxShopPins caps the /map payload (#213); past it the map needs clustering
// or paging by area.
const MaxShopPins = 2000

// ShopPins returns the map pin of every shop with a published coffee (at most
// MaxShopPins), grouped by city then name, both in zh-TW order (#733). Only the six columns the map needs
// are read (no descriptions / image URLs).
func (s *Store) ShopPins(ctx context.Context) ([]*ShopPin, error) {
	rows, err := s.db.Query(ctx, `SELECT id, slug, name, city, lat, lng FROM shops s
		WHERE `+hasPublishedCoffee+` ORDER BY city COLLATE zh_tw, name COLLATE zh_tw, id LIMIT $1`, MaxShopPins)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	var out []*ShopPin
	for rows.Next() {
		p := &ShopPin{}
		if err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.City, &p.Lat, &p.Lng); err != nil {
			return nil, mapErr(err)
		}
		out = append(out, p)
	}
	return out, mapErr(rows.Err())
}

// ReferencedImageKeys returns those of keys (media-bucket object keys such as
// "shops/<id>/logo-….jpg") that a shop logo or banner or a coffee gallery
// (drafts included) still points at. Used to find orphaned objects page by
// page. An image is only ever saved on the listing whose ID is in its key, so
// each key is checked against one row.
func (s *Store) ReferencedImageKeys(ctx context.Context, keys []string) ([]string, error) {
	rows, err := s.db.Query(ctx, `
		WITH k AS (
			SELECT key, split_part(key, '/', 1) AS kind, split_part(key, '/', 2) AS id
			FROM unnest($1::text[]) AS key
			WHERE key ~ '^(shops|coffees)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
		)
		SELECT key FROM k WHERE kind = 'shops' AND EXISTS (
			SELECT 1 FROM shops s WHERE s.id = k.id::uuid
			  AND (position(k.key in COALESCE(s.logo_url, '')) > 0 OR position(k.key in COALESCE(s.banner_url, '')) > 0))
		UNION ALL
		SELECT key FROM k WHERE kind = 'coffees' AND EXISTS (
			SELECT 1 FROM coffees c, unnest(c.image_urls) AS u
			WHERE c.id = k.id::uuid AND position(k.key in u) > 0)`, keys)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, mapErr(err)
		}
		out = append(out, k)
	}
	return out, mapErr(rows.Err())
}
