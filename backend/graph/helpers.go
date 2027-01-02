package graph

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math"
	"math/big"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/99designs/gqlgen/graphql"
	"github.com/google/uuid"
	"github.com/vikstrous/dataloadgen"
	"golang.org/x/text/unicode/norm"

	"github.com/underthecea/monicacafe/backend/graph/model"
	"github.com/underthecea/monicacafe/backend/internal/auth"
	"github.com/underthecea/monicacafe/backend/internal/middleware"
	"github.com/underthecea/monicacafe/backend/internal/platform/money"
	"github.com/underthecea/monicacafe/backend/internal/platform/twfmt"
	"github.com/underthecea/monicacafe/backend/internal/platform/tz"
	"github.com/underthecea/monicacafe/backend/internal/search"
	"github.com/underthecea/monicacafe/backend/internal/storage"
	"github.com/underthecea/monicacafe/backend/internal/store"
)

// ─── Viewer / authorisation ───────────────────────────────────────────────────

func viewer(ctx context.Context) *auth.Claims { return middleware.ClaimsFromContext(ctx) }

func requireViewer(ctx context.Context) (*auth.Claims, error) {
	c := viewer(ctx)
	if c == nil {
		return nil, errUnauthenticated()
	}
	return c, nil
}

// isAdmin reads the role in the claims. tokenGate has already checked them
// against the database for this operation (queries and mutations, #284), and
// every role change bumps the token version, so this is the stored role.
func isAdmin(c *auth.Claims) bool { return c != nil && c.Role == string(model.UserRoleAdmin) }

// ownedShop loads a shop and checks the viewer may manage it.
func (r *Resolver) ownedShop(ctx context.Context, c *auth.Claims, shopID string) (*store.Shop, error) {
	if !isUUID(shopID) {
		return nil, errNotFound("shop")
	}
	sh, err := r.Store.ShopByID(ctx, shopID)
	if errors.Is(err, store.ErrNotFound) {
		return nil, errNotFound("shop")
	}
	if err != nil {
		return nil, err
	}
	if err := mayManageShop(c, sh); err != nil {
		return nil, err
	}
	return sh, nil
}

// mayManageShop checks the viewer may change a loaded shop.
func mayManageShop(c *auth.Claims, sh *store.Shop) error {
	if sh.OwnerID != c.UserID && !isAdmin(c) {
		// A suspended shop is hidden from shop(slug:), so to others it
		// reads as an id that doesn't exist (#916).
		if sh.SuspendedAt != nil {
			return errNotFound("shop")
		}
		return errForbidden("you do not manage this shop")
	}
	// A suspended shop is read-only for its owner (#282); admins may still
	// act on it. Every caller is a mutation.
	if sh.SuspendedAt != nil && !isAdmin(c) {
		return errShopSuspended()
	}
	return nil
}

// shopWrite runs fn in a transaction that first locks the shop and checks
// its suspension again (#487). ownedShop's check is a read before the write:
// an admin's suspension committing in between would otherwise let the write
// land on a shop that is already read-only. Admins may still act; when they
// act on a shop that isn't theirs, the write is recorded in the audit log in
// the same transaction (#632).
func (r *Resolver) shopWrite(ctx context.Context, c *auth.Claims, shopID string, fn func(tx *store.Store) error) error {
	return r.Store.InTx(ctx, func(tx *store.Store) error {
		suspended, ownerID, err := tx.LockShopForWrite(ctx, shopID)
		if errors.Is(err, store.ErrNotFound) {
			return errNotFound("shop")
		}
		if err != nil {
			return err
		}
		if suspended && !isAdmin(c) {
			return errShopSuspended()
		}
		if err := fn(tx); err != nil {
			return err
		}
		if ownerID == c.UserID {
			return nil
		}
		return tx.Audit(ctx, store.AuditEntry{ActorID: &c.UserID, Action: store.AuditAdminEdit,
			TargetType: store.AuditShop, TargetID: shopID, Reason: mutationName(ctx)})
	})
}

// mutationName is the GraphQL field being resolved ("updateCoffee"), for
// audit entries; empty outside a resolver.
func mutationName(ctx context.Context) string {
	if fc := graphql.GetFieldContext(ctx); fc != nil && fc.Field.Field != nil {
		return fc.Field.Name
	}
	return ""
}

// ownedCoffee loads a coffee and checks the viewer manages its shop.
func (r *Resolver) ownedCoffee(ctx context.Context, c *auth.Claims, coffeeID string) (*store.Coffee, error) {
	if !isUUID(coffeeID) {
		return nil, errNotFound("coffee")
	}
	co, err := r.Store.CoffeeByID(ctx, coffeeID)
	if errors.Is(err, store.ErrNotFound) {
		return nil, errNotFound("coffee")
	}
	if err != nil {
		return nil, err
	}
	sh, err := r.Store.ShopByID(ctx, co.ShopID)
	if err != nil {
		return nil, err
	}
	// Someone else's hidden coffee (draft, taken down, shop suspended) is
	// NOT_FOUND, as coffee(id:) is null for it: FORBIDDEN would tell it apart
	// from an id that doesn't exist (#914, as comments in #659).
	if sh.OwnerID != c.UserID && !isAdmin(c) && !co.Public() {
		return nil, errNotFound("coffee")
	}
	if err := mayManageShop(c, sh); err != nil {
		return nil, err
	}
	return co, nil
}

// canSeeDrafts reports whether the viewer may see unpublished coffees of a shop.
func (r *Resolver) canSeeDrafts(ctx context.Context, shopID string) (bool, error) {
	c := viewer(ctx)
	if c == nil {
		return false, nil
	}
	if isAdmin(c) {
		return true, nil
	}
	sh, err := r.loadersFor(ctx).ShopByID.Load(ctx, shopID)
	if err != nil {
		if isLoaderNotFound(err) {
			return false, nil
		}
		return false, err
	}
	return sh.OwnerID == c.UserID, nil
}

func isLoaderNotFound(err error) bool {
	return errors.Is(err, dataloadgen.ErrNotFound) || errors.Is(err, store.ErrNotFound)
}

// issueTokens creates an access/refresh token pair and records the refresh
// token, for the token version u was read at: if sign-out-everywhere, a
// password change or a suspension committed since, no session starts (#525).
func (r *Resolver) issueTokens(ctx context.Context, u *store.User) (*model.AuthPayload, error) {
	refresh, err := r.Auth.IssueRefreshToken(u.ID)
	if err != nil {
		return nil, fmt.Errorf("issue refresh token: %w", err)
	}
	err = r.Store.StartSession(ctx, u.ID, u.TokenVersion, refresh.JTIHash, refresh.ExpiresAt)
	if errors.Is(err, store.ErrStaleSession) || errors.Is(err, store.ErrNotFound) {
		return nil, errUnauthenticated()
	}
	if err != nil {
		return nil, fmt.Errorf("save refresh token: %w", err)
	}
	return r.authPayload(u, refresh.Token)
}

// refreshResult is what RefreshToken does after a successful rotation.
type refreshResult int

const (
	refreshIssue            refreshResult = iota // issue the access token
	refreshSuspended                             // revoke everything, refuse
	refreshRevokedMeanwhile                      // sessions were ended after the rotation: refuse
)

// refreshOutcome decides whether a rotated refresh may become an access
// token: the user (read after the rotation) must not be suspended, and their
// token version must still be the one the successor was saved under, else a
// revoke committed in between and already ended the new session (#581).
func refreshOutcome(rotatedVersion int, u *store.User) refreshResult {
	if u.SuspendedAt != nil {
		return refreshSuspended
	}
	if u.TokenVersion != rotatedVersion {
		return refreshRevokedMeanwhile
	}
	return refreshIssue
}

// authPayload pairs a fresh access token with an already-recorded refresh token.
func (r *Resolver) authPayload(u *store.User, refreshToken string) (*model.AuthPayload, error) {
	access, err := r.Auth.IssueAccessToken(u.ID, u.Role, u.TokenVersion)
	if err != nil {
		return nil, fmt.Errorf("issue access token: %w", err)
	}
	user := toUser(u)
	user.RevealEmail = true
	return &model.AuthPayload{AccessToken: access, RefreshToken: refreshToken, User: user}, nil
}

// ─── Conversions ──────────────────────────────────────────────────────────────

func toUser(u *store.User) *model.User {
	return &model.User{
		ID: u.ID, EmailAddr: u.Email, DisplayName: u.DisplayName,
		RoleValue: model.UserRole(u.Role), CreatedAt: u.CreatedAt, SuspendedAt: u.SuspendedAt,
	}
}

// deletedAuthor stands in for a comment author whose account was deleted after
// the comments were read in this request (DeleteUser removes both in one
// transaction, so only a request in flight can see the gap). Comment.user is
// non-null, and an error would null the comment, the list and the coffee, so
// one vanished author would turn the whole coffee page into a 404 (#771). The
// empty display name tells the frontend to show "deleted account".
func deletedAuthor(id string) *model.User {
	return &model.User{ID: id, RoleValue: model.UserRoleBuyer}
}

func toShop(s *store.Shop) *model.Shop {
	return &model.Shop{
		ID: s.ID, OwnerID: s.OwnerID, Slug: s.Slug, Name: s.Name, Description: s.Description,
		LogoURL: s.LogoURL, BannerURL: s.BannerURL, City: s.City, Lat: s.Lat, Lng: s.Lng,
		CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt, SuspendedAt: s.SuspendedAt,
	}
}

func toCoffee(c *store.Coffee) *model.Coffee {
	return &model.Coffee{
		ID: c.ID, ShopID: c.ShopID, Name: c.Name, Slug: c.Slug, Description: c.Description,
		OriginCountryID: c.OriginCountryID, VarietyID: c.VarietyID,
		ProcessingMethodID: c.ProcessingMethodID, RoastLevel: toRoastLevel(c.RoastLevel),
		FlavorNotes: c.FlavorNotes, ImageUrls: c.ImageURLs, IsPublished: c.IsPublished,
		TakenDown: c.RemovedAt != nil, TakenDownAt: c.RemovedAt,
		CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
		Producer: c.Producer, Region: c.Region, AltitudeMinM: c.AltitudeMinM, AltitudeMaxM: c.AltitudeMaxM,
		BrewMethod: toBrewMethod(c.BrewMethod), HarvestYear: c.HarvestYear,
	}
}

// toBrewMethod maps the stored brew method; nil or an unknown value (the
// DB CHECK makes that impossible today) is "not given".
// toRoastLevel maps a stored roast level to the enum; NULL (not given) and an
// unknown stored value read as nil.
func toRoastLevel(s *string) *model.RoastLevel {
	if s == nil {
		return nil
	}
	r := model.RoastLevel(*s)
	if !r.IsValid() {
		return nil
	}
	return &r
}

// roastLevelParam validates an optional roast level for the store; nil stays
// nil (not given, #176).
func roastLevelParam(r *model.RoastLevel) (*string, error) {
	if r == nil {
		return nil, nil
	}
	if !r.IsValid() {
		return nil, errBadInput("roastLevel", "invalid roast level")
	}
	s := string(*r)
	return &s, nil
}

func toBrewMethod(s *string) *model.BrewMethod {
	if s == nil {
		return nil
	}
	m := model.BrewMethod(*s)
	if !m.IsValid() {
		return nil
	}
	return &m
}

// brewMethodsMatching lists the stored brew methods a buyer asking for m
// should see: an omni roast suits filter and espresso alike, but asking for
// omni means "works both ways", so it matches only OMNI.
func brewMethodsMatching(m model.BrewMethod) []string {
	switch m {
	case model.BrewMethodFilter, model.BrewMethodEspresso:
		return []string{string(m), string(model.BrewMethodOmni)}
	default:
		return []string{string(m)}
	}
}

// brewMethodParam validates an optional brew method for the store; nil stays
// nil (not given).
func brewMethodParam(m *model.BrewMethod) (*string, error) {
	if m == nil {
		return nil, nil
	}
	if !m.IsValid() {
		return nil, errBadInput("brewMethod", "invalid brew method")
	}
	s := string(*m)
	return &s, nil
}

func toCoffees(cs []*store.Coffee) []*model.Coffee {
	out := make([]*model.Coffee, len(cs))
	for i, c := range cs {
		out[i] = toCoffee(c)
	}
	return out
}

// toVariant: isAvailable ("buyable now") follows the same rule as the store's
// buyableVariant and the cart: on sale, in stock and at least NT$1, so an
// option stored at NT$0 before #358 reads sold out everywhere (#456).
func toVariant(v *store.Variant) *model.Variant {
	return &model.Variant{
		ID: v.ID, Grind: model.GrindOption(v.Grind), WeightG: v.WeightG,
		PriceTwd: money.TWD(v.PriceTWD), Stock: v.Stock,
		IsAvailable: v.IsAvailable && v.Stock > 0 && v.PriceTWD >= MinCartPriceTWD, OnSale: v.IsAvailable,
		UpdatedAt: v.UpdatedAt,
	}
}

func toComment(c *store.Comment) *model.Comment {
	return &model.Comment{ID: c.ID, UserID: c.UserID, CoffeeID: c.CoffeeID, Body: c.Body, CreatedAt: c.CreatedAt, EditedAt: c.EditedAt, FromShop: c.FromShop}
}

func toComments(cs []*store.Comment) []*model.Comment {
	out := make([]*model.Comment, len(cs))
	for i, c := range cs {
		out[i] = toComment(c)
	}
	return out
}

// ─── Pagination ───────────────────────────────────────────────────────────────

const (
	defaultPageSize = 20
	maxPageSize     = 100
	// maxOffset is the deepest row any list pages to. The site's deepest link
	// is page 10,000 of 12 (lib/pagination.ts MAX_PAGE), and no list holds
	// a million rows, so nothing real is cut off (#778).
	maxOffset = 1_000_000
)

// page clamps a list's limit to 1..maxPageSize and its offset to ≥ 0. An
// offset past maxOffset gives an empty page as LIMIT 0: Postgres stops before
// reading a row, where OFFSET 9e18 would sort the whole filtered set first and
// throw it away (#778). totalCount still reports the real total.
func page(limit, offset *int) (int, int) {
	l, o := defaultPageSize, 0
	if limit != nil {
		l = min(max(*limit, 1), maxPageSize)
	}
	if offset != nil && *offset > 0 {
		o = *offset
	}
	if o > maxOffset {
		return 0, maxOffset
	}
	return l, o
}

// similarLimit clamps Coffee.similar's limit: default 4, between 1 and 12.
func similarLimit(limit *int) int {
	if limit == nil {
		return 4
	}
	return min(max(*limit, 1), 12)
}

// ─── Validation ───────────────────────────────────────────────────────────────

func isUUID(s string) bool {
	// uuid.Parse also takes "urn:uuid:<id>", which Postgres' uuid type
	// refuses (22P02 → mapped to not-found, or INTERNAL where the raw list
	// reaches SQL, #585). Accept only the spellings both sides read.
	if len(s) >= 4 && strings.EqualFold(s[:4], "urn:") {
		return false
	}
	// uuid.Parse ignores the first and last byte of a 38-character ID;
	// Postgres reads only "{…}" (#908).
	if len(s) == 38 && (s[0] != '{' || s[37] != '}') {
		return false
	}
	_, err := uuid.Parse(s)
	return err == nil
}

// canonicalUUID returns the spelling Postgres and this API emit (lowercase,
// hyphenated) for an ID isUUID accepted. Uppercase, braces and the hyphen-less
// form reach the same row (#333), but request-scoped loaders and ID
// comparisons key on the canonical form, so resolvers that clear a loader or
// compare with stored IDs canonicalise first (#401). Invalid input comes back
// unchanged.
func canonicalUUID(s string) string {
	if !isUUID(s) {
		return s
	}
	u, err := uuid.Parse(s)
	if err != nil {
		return s
	}
	return u.String()
}

// requireUUID validates an ID argument, reporting the field on failure.
func requireUUID(field, s string) error {
	if !isUUID(s) {
		return errBadInput(field, field+" is not a valid ID")
	}
	return nil
}

// cleanText trims s, rejects control and invisible formatting characters, and
// checks its length in characters is within [min, max]. It is for single-line
// fields; cleanMultiline also allows line breaks.
func cleanText(field, s string, minLen, maxLen int) (string, error) {
	return cleanTextMode(field, s, minLen, maxLen, false)
}

// cleanMultiline is cleanText for free-text fields (descriptions, comments):
// "\n" is allowed and "\r\n", U+2028 and U+2029 are normalised to it (#1089).
func cleanMultiline(field, s string, minLen, maxLen int) (string, error) {
	return cleanTextMode(field, s, minLen, maxLen, true)
}

// badTextRune reports whether r is a Unicode control (Cc) or format (Cf)
// character: NUL, bidi overrides, zero-width spaces and the like. The
// zero-width joiner stays because emoji sequences need it; a newline stays
// when multiline. U+2028 / U+2029 (line and paragraph separators, Zl / Zp)
// break a line like "\n", so single-line text refuses them too (#1089);
// cleanMultiline turns them into "\n" first.
func badTextRune(r rune, multiline bool) bool {
	switch {
	case r == '\n', r == '\u2028', r == '\u2029':
		return !multiline
	case r == '\u200d':
		return false
	case twfmt.HasBlankLookingRune(string(r)):
		// Hangul fillers, the Braille blank: letters that render as nothing,
		// so a name or comment made of them looks empty (#286).
		return true
	}
	return unicode.Is(unicode.Cc, r) || unicode.Is(unicode.Cf, r)
}

// hasVisibleRune reports whether s has a rune that draws something on its
// own: not white space, the zero-width joiner, or a non-spacing / enclosing
// mark (combining marks, U+034F, variation selectors are all Mn).
func hasVisibleRune(s string) bool {
	for _, r := range s {
		if r == '\u200d' || unicode.IsSpace(r) || unicode.In(r, unicode.Mn, unicode.Me) {
			continue
		}
		return true
	}
	return false
}

var multilineBreaks = strings.NewReplacer("\r\n", "\n", "\u2028", "\n", "\u2029", "\n")

func cleanTextMode(field, s string, minLen, maxLen int, multiline bool) (string, error) {
	if multiline {
		s = multilineBreaks.Replace(s)
	}
	s = strings.TrimSpace(s)
	if !utf8.ValidString(s) {
		return "", errBadInput(field, field+" is not valid text")
	}
	// Stored composed (NFC): searches fold the query the same way, so text
	// pasted with decomposed accents ("Narin\u0303o") still matches (#1026).
	// NFC, not NFKC: full-width zh-TW punctuation stays as typed.
	s = norm.NFC.String(s)
	for _, r := range s {
		if badTextRune(r, multiline) {
			return "", errBadInput(field, field+" contains characters that are not allowed")
		}
	}
	n := utf8.RuneCountInString(s)
	if minLen > 0 && n > 0 && !hasVisibleRune(s) {
		// Only joiners, combining marks or variation selectors: the text
		// renders blank, like the fillers badTextRune refuses (#419).
		return "", errBadInput(field, field+" must contain visible text")
	}
	if n < minLen || n > maxLen {
		if minLen > 0 {
			return "", errBadInput(field, fmt.Sprintf("%s must be %d–%d characters", field, minLen, maxLen))
		}
		return "", errBadInput(field, fmt.Sprintf("%s must be at most %d characters", field, maxLen))
	}
	return s, nil
}

func cleanOptMultiline(field string, s *string, minLen, maxLen int) (*string, error) {
	if s == nil {
		return nil, nil
	}
	v, err := cleanMultiline(field, *s, minLen, maxLen)
	if err != nil {
		return nil, err
	}
	return &v, nil
}

func cleanOptText(field string, s *string, minLen, maxLen int) (*string, error) {
	if s == nil {
		return nil, nil
	}
	v, err := cleanText(field, *s, minLen, maxLen)
	if err != nil {
		return nil, err
	}
	return &v, nil
}

// validatePasswordChange checks a changePassword input before any database
// work: the new password must meet the strength rule and differ from the
// current one.
func validatePasswordChange(current, next string) error {
	if current == "" {
		return errBadInput("currentPassword", "current password is required")
	}
	if err := auth.ValidatePassword(next); err != nil {
		return errBadInput("newPassword", err.Error())
	}
	if next == current {
		return errBadInput("newPassword", "new password must differ from the current one")
	}
	return nil
}

// normaliseEmail NFKC-folds (a zh-TW IME types full-width "ｊｏｈｎ＠…", #731),
// trims and lowercases, then checks the address parses. Register and login
// both go through it so they agree on the stored form.
func normaliseEmail(s string) (string, error) {
	// Format characters (zero-width space, LTR marks, …) come along when an
	// address is copied from a chat or a web page; no address can contain one
	// (new ones are ASCII, #439), so FoldEmail drops them (#878).
	s = twfmt.FoldEmail(s)
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s || len(s) > 254 {
		return "", errBadInput("email", "email address is invalid")
	}
	return s, nil
}

// emailLabelRe is one DNS label: letters, digits and inner hyphens.
var emailLabelRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$`)

// normaliseNewEmail is normaliseEmail plus the checks a new account's address
// must pass (#439): ASCII only after NFKC folding (#731; a non-folding "é@x.com" would be a second
// account beside "a@x.com"), a local part of at most 64 bytes, and a domain
// that can receive mail: two or more DNS labels, no address literal. Login
// keeps the looser normaliseEmail so accounts stored before stay reachable.
func normaliseNewEmail(s string) (string, error) {
	s, err := normaliseEmail(s)
	if err != nil {
		return "", err
	}
	bad := errBadInput("email", "email address is invalid")
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return "", bad
		}
	}
	at := strings.LastIndexByte(s, '@')
	local, domain := s[:at], s[at+1:]
	if len(local) > 64 || len(domain) > 253 {
		return "", bad
	}
	labels := strings.Split(domain, ".")
	if len(labels) < 2 {
		return "", bad
	}
	for _, l := range labels {
		if len(l) > 63 || !emailLabelRe.MatchString(l) {
			return "", bad
		}
	}
	if tld := labels[len(labels)-1]; tld[0] >= '0' && tld[0] <= '9' {
		return "", bad // "a@1.2.3.4"
	}
	return s, nil
}

var slugRe = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func normaliseShopSlug(s string) (string, error) {
	// NFKC first: a slug typed in a zh-TW IME's full-width mode (ｍｙ－ｓｈｏｐ)
	// is my-shop (#936).
	s = strings.ToLower(strings.TrimSpace(norm.NFKC.String(s)))
	if len(s) < 3 || len(s) > 48 || !slugRe.MatchString(s) {
		return "", errBadInput("slug", "slug must be 3–48 lowercase letters, digits or single hyphens")
	}
	return s, nil
}

// slugify derives an ASCII slug from a (possibly Chinese) name. Non-ASCII
// characters are dropped; an empty result falls back to "coffee".
func slugify(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			dash = false
		case b.Len() > 0 && !dash:
			b.WriteByte('-')
			dash = true
		}
	}
	s := strings.TrimSuffix(b.String(), "-")
	if len(s) > 60 {
		s = strings.TrimSuffix(s[:60], "-")
	}
	if s == "" {
		s = "coffee"
	}
	return s
}

// maxCoffeeName is the longest coffee name (runes) the API accepts.
const maxCoffeeName = 120

// Provenance limits (migration 010 repeats them as CHECKs).
const (
	maxProvenanceText = 100
	maxAltitudeM      = 6000
)

// validateAltitude checks a growing altitude in metres: both nil (not given),
// a single height (min only) or a range with max ≥ min, all within
// 0–maxAltitudeM. A max without a min is an error.
func validateAltitude(minM, maxM *int) error {
	if minM == nil {
		if maxM != nil {
			return errBadInput("altitudeMinM", "give the lowest altitude before the highest")
		}
		return nil
	}
	if *minM < 0 || *minM > maxAltitudeM {
		return errBadInput("altitudeMinM", fmt.Sprintf("altitude must be 0–%d m", maxAltitudeM))
	}
	if maxM != nil {
		if *maxM < 0 || *maxM > maxAltitudeM {
			return errBadInput("altitudeMaxM", fmt.Sprintf("altitude must be 0–%d m", maxAltitudeM))
		}
		if *maxM < *minM {
			return errBadInput("altitudeMaxM", "the highest altitude can't be below the lowest")
		}
	}
	return nil
}

// Harvest years (migration 012's CHECK is the wider 2000–2100).
const (
	minHarvestYear = 2000
	maxHarvestYear = 2100
)

// validateHarvestYear checks an optional crop year: nil is "not given";
// otherwise minHarvestYear through the current year in Taipei, because a
// crop can't be harvested in the future.
func validateHarvestYear(field string, year *int, now time.Time) error {
	if year == nil {
		return nil
	}
	latest := tz.ToTaipei(now).Year()
	if *year < minHarvestYear || *year > latest {
		return errBadInput(field, fmt.Sprintf("harvest year must be %d–%d", minHarvestYear, latest))
	}
	return nil
}

// cleanProvenance trims the optional producer / region texts; nil stays "".
// requireCoffeeEssentials checks the details a new coffee must have (owner's
// answer on #176): a variety, a producer, a region and an altitude. Origin
// and process are non-null in the schema and checked by validateRefs; the
// flavour notes by requireFlavorNotes. producer / region are already cleaned.
func requireCoffeeEssentials(varietyID *string, producer, region string, altitudeMinM *int) error {
	switch {
	case varietyID == nil || strings.TrimSpace(*varietyID) == "":
		return errBadInput("varietyId", "choose a variety (Heirloom or Landrace when there's no named cultivar)")
	case producer == "":
		return errBadInput("producer", "add the producer (farm, estate, cooperative or washing station)")
	case region == "":
		return errBadInput("region", "add the region")
	case altitudeMinM == nil:
		return errBadInput("altitudeMinM", "add the altitude")
	}
	return nil
}

// A value that renders blank (only joiners or combining marks) is refused
// like updateCoffee refuses it, rather than passing as "given" (#531).
func cleanProvenance(producer, region *string) (string, string, error) {
	var p, rg string
	var err error
	if producer != nil {
		if p, err = cleanProvenanceText("producer", *producer); err != nil {
			return "", "", err
		}
	}
	if region != nil {
		if rg, err = cleanProvenanceText("region", *region); err != nil {
			return "", "", err
		}
	}
	return p, rg, nil
}

// cleanProvenanceText trims one optional provenance text: "" means not given,
// anything else must draw something.
func cleanProvenanceText(field, s string) (string, error) {
	v, err := cleanText(field, s, 0, maxProvenanceText)
	if err != nil {
		return "", err
	}
	if v != "" && !hasVisibleRune(v) {
		return "", errBadInput(field, field+" must contain visible text")
	}
	return v, nil
}

// copyName appends suffix to name, trimming the end of name (by runes, then
// trailing spaces) so the result fits maxCoffeeName.
// duplicateName is the name of duplicateCoffee's copy: the caller's (cleaned)
// or the source's + " (copy)". Either way the copy is a new listing, so its
// name gets the contact check, even when it only repeats a stored name from
// before the filter (#871); without a name the copy used to skip it.
func duplicateName(source string, name *string) (string, error) {
	newName := copyName(source, " (copy)")
	if name != nil {
		var err error
		if newName, err = cleanText("name", *name, 1, maxCoffeeName); err != nil {
			return "", err
		}
	}
	if err := noContactInfo("name", newName); err != nil {
		return "", err
	}
	return newName, nil
}

// duplicateTextCheck is the contact check for the rest of the text a
// duplicate copies (#1090): a source saved before the filter, or before it
// was tightened, may hold a phone number or LINE id in its description,
// flavour notes, producer or region, and the copy is a new listing that
// createCoffee would refuse. The error names the first field that fails.
func duplicateTextCheck(src *store.Coffee) error {
	if err := noContactInfo("description", src.Description); err != nil {
		return err
	}
	if err := noNewContactInfoNotes(src.FlavorNotes, nil); err != nil {
		return err
	}
	if err := noContactInfo("producer", src.Producer); err != nil {
		return err
	}
	return noContactInfo("region", src.Region)
}

func copyName(name, suffix string) string {
	room := maxCoffeeName - utf8.RuneCountInString(suffix)
	if r := []rune(name); len(r) > room {
		name = strings.TrimRight(string(r[:room]), " ")
	}
	return name + suffix
}

const suffixAlphabet = "abcdefghijkmnpqrstuvwxyz23456789"

// randomSuffix returns n characters from an unambiguous lowercase alphabet.
func randomSuffix(n int) (string, error) {
	b := make([]byte, n)
	max := big.NewInt(int64(len(suffixAlphabet)))
	for i := range b {
		x, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		b[i] = suffixAlphabet[x.Int64()]
	}
	return string(b), nil
}

// mediaURL validates an optional image URL: "" (clear) or a URL served from
// the configured bucket under keyPrefix, i.e. one createImageUpload issued for
// this shop or coffee. Arbitrary hosts are refused so sellers can't hot-link
// (or link out) and the CSP can stay narrow.
func (r *Resolver) mediaURL(field string, s *string, keyPrefix string) (*string, error) {
	if s == nil {
		return nil, nil
	}
	v := strings.TrimSpace(*s)
	if v == "" {
		return &v, nil
	}
	if err := r.checkMediaURL(field, v, keyPrefix); err != nil {
		return nil, err
	}
	return &v, nil
}

func (r *Resolver) checkMediaURL(field, v, keyPrefix string) error {
	if r.Media == nil {
		return errBadInput(field, "image uploads are not configured on this server")
	}
	// Only keys createImageUpload issues (NewKey's shape) under this listing's
	// prefix are saved (#410); thumbnails and mid-sizes (…thumb.webp, …mid.webp) are derived from an
	// original and never match that shape.
	key := r.Media.KeyOf(v)
	if len(v) > 2048 || !strings.HasPrefix(key, keyPrefix) || !storage.IsImageKey(key) {
		return errBadInput(field, field+" must be an image uploaded for this listing")
	}
	return nil
}

const maxCoffeeImages = 8

// expectedImageURLs checks updateCoffee's expectedImageUrls (#1098): only with
// a new gallery, at most maxCoffeeImages, each trimmed as imageUrls is. nil =
// no check; [] expects an empty gallery. The URLs are compared with the stored
// ones, never stored, so they need no media-URL check.
func expectedImageURLs(urls []string, withImages bool) ([]string, error) {
	if urls == nil {
		return nil, nil
	}
	if !withImages {
		return nil, errBadInput("expectedImageUrls", "expectedImageUrls only goes with imageUrls")
	}
	if len(urls) > maxCoffeeImages {
		return nil, errBadInput("expectedImageUrls", fmt.Sprintf("at most %d photos", maxCoffeeImages))
	}
	out := make([]string, len(urls))
	for i, u := range urls {
		out[i] = strings.TrimSpace(u)
	}
	return out, nil
}

// coffeeImageURLs validates a replacement gallery. nil = unchanged.
func (r *Resolver) coffeeImageURLs(urls []string, coffeeID string) ([]string, error) {
	if urls == nil {
		return nil, nil
	}
	out := make([]string, 0, len(urls))
	seen := make(map[string]bool, len(urls))
	for _, u := range urls {
		u = strings.TrimSpace(u)
		if seen[u] {
			continue
		}
		if err := r.checkMediaURL("imageUrls", u, storage.CoffeePrefix(coffeeID)); err != nil {
			return nil, err
		}
		seen[u] = true
		out = append(out, u)
	}
	if len(out) > maxCoffeeImages {
		return nil, errBadInput("imageUrls", fmt.Sprintf("at most %d photos", maxCoffeeImages))
	}
	return out, nil
}

const (
	maxFlavorNotes   = 10
	maxFlavorNoteLen = 30
	// flavorNoteSeparators are what the dashboard splits its notes line on
	// (parseFlavorNotes in frontend/lib/dashboard/validate.ts).
	flavorNoteSeparators = ",，、"
)

// cleanFlavorNotes trims, de-duplicates (case-insensitively) and bounds flavor notes.
func cleanFlavorNotes(notes []string) ([]string, error) {
	if notes == nil {
		return nil, nil
	}
	out := make([]string, 0, len(notes))
	seen := make(map[string]bool, len(notes))
	for _, n := range notes {
		n = norm.NFC.String(strings.TrimSpace(n)) // composed, as cleanTextMode (#1026)
		if n == "" {
			continue
		}
		for _, r := range n {
			if badTextRune(r, false) {
				return nil, errBadInput("flavorNotes", "flavorNotes contain characters that are not allowed")
			}
		}
		// The dashboard edits notes as one comma / 、 separated line, so a note
		// holding a separator would be split in two by the next save (#666).
		// A note of only joiners / combining marks would satisfy "at least one
		// note" while showing nothing, as provenance text can't (#781).
		if !hasVisibleRune(n) {
			return nil, errBadInput("flavorNotes", "a flavor note must contain visible text")
		}
		if strings.ContainsAny(n, flavorNoteSeparators) {
			return nil, errBadInput("flavorNotes", "a flavor note can't contain a comma or 、")
		}
		if utf8.RuneCountInString(n) > maxFlavorNoteLen {
			return nil, errBadInput("flavorNotes", fmt.Sprintf("each flavor note must be at most %d characters", maxFlavorNoteLen))
		}
		k := strings.ToLower(n)
		if seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, n)
	}
	if len(out) > maxFlavorNotes {
		return nil, errBadInput("flavorNotes", fmt.Sprintf("at most %d flavor notes", maxFlavorNotes))
	}
	return out, nil
}

// requireFlavorNotes is cleanFlavorNotes for a list that must end up with at
// least one note (#181): always on create, and on update whenever the list is
// given. nil (an update that leaves the notes alone) stays nil.
func requireFlavorNotes(notes []string, given bool) ([]string, error) {
	if !given {
		return nil, nil
	}
	out, err := cleanFlavorNotes(notes)
	if err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, errBadInput("flavorNotes", "add at least one flavor note")
	}
	return out, nil
}

const (
	maxVariants = 10
	maxWeightG  = 10_000
	maxPriceTWD = 1_000_000
	maxStock    = 100_000
)

// clampPriceFilter caps a price filter bound at the largest INTEGER Postgres
// stores (#430). GraphQL Int is 64-bit here and price_twd is int4, so a larger
// bound couldn't be encoded (a 500); every stored price is below the cap, so
// clamping keeps the filter's meaning exactly.
func clampPriceFilter(v int) int64 {
	if v > math.MaxInt32 {
		return math.MaxInt32
	}
	return int64(v)
}

func validateVariants(vs []*model.VariantInput) ([]store.CreateVariantParams, error) {
	if len(vs) == 0 || len(vs) > maxVariants {
		return nil, errBadInput("variants", fmt.Sprintf("a coffee needs 1–%d variants", maxVariants))
	}
	seen := make(map[string]bool, len(vs))
	out := make([]store.CreateVariantParams, 0, len(vs))
	for _, v := range vs {
		p, err := validateVariant(v, variantsField)
		if err != nil {
			return nil, err
		}
		key := fmt.Sprintf("%s/%d", p.Grind, p.WeightG)
		if seen[key] {
			return nil, errBadInput("variants", "duplicate grind and weight combination")
		}
		seen[key] = true
		out = append(out, p)
	}
	return out, nil
}

// variantsField names every option error "variants": createCoffee's options
// are one list, shown together on the new-coffee form.
func variantsField(string) string { return "variants" }

// ownField names an option error after the input field itself, so addVariant
// and updateVariant errors land under the right box on the option editor (#801).
func ownField(name string) string { return name }

// validateVariant checks one new variant's fields; field names each error.
func validateVariant(v *model.VariantInput, field func(string) string) (store.CreateVariantParams, error) {
	if v == nil || !v.Grind.IsValid() {
		return store.CreateVariantParams{}, errBadInput(field("grind"), "invalid grind option")
	}
	if v.WeightG <= 0 || v.WeightG > maxWeightG {
		return store.CreateVariantParams{}, errBadInput(field("weightG"), fmt.Sprintf("weightG must be 1–%d", maxWeightG))
	}
	if err := checkPrice(field("priceTwd"), v.PriceTwd); err != nil {
		return store.CreateVariantParams{}, err
	}
	if err := checkStock(field("stock"), v.Stock); err != nil {
		return store.CreateVariantParams{}, err
	}
	return store.CreateVariantParams{
		Grind: string(v.Grind), WeightG: v.WeightG, PriceTWD: int64(v.PriceTwd), Stock: v.Stock,
	}, nil
}

// checkPrice: an option costs NT$1 or more, the cart's minimum
// (MinCartPriceTWD); an NT$0 option could never be bought (#358).
func checkPrice(field string, p int) error {
	if p < MinCartPriceTWD || p > maxPriceTWD {
		return errBadInput(field, fmt.Sprintf("priceTwd must be %d–%d", MinCartPriceTWD, maxPriceTWD))
	}
	return nil
}

func checkStock(field string, n int) error {
	if n < 0 || n > maxStock {
		return errBadInput(field, fmt.Sprintf("stock must be 0–%d", maxStock))
	}
	return nil
}

// emptyShopUpdate reports whether an updateShop input changes nothing (#445).
// Such an UPDATE would still fire trg_shops_updated_at, so the shop would read
// as edited; it is refused like an empty variant update.
func emptyShopUpdate(p store.UpdateShopParams) bool {
	return p.Name == nil && p.Description == nil && p.LogoURL == nil && p.BannerURL == nil &&
		p.City == nil && p.Lat == nil && p.Lng == nil && !p.ClearLocation
}

// emptyCoffeeUpdate reports whether an updateCoffee input changes nothing
// (#467), refused like an empty shop or variant update. Migration 028 also
// keeps an UPDATE that changes nothing from moving updated_at.
func emptyCoffeeUpdate(p store.UpdateCoffeeParams) bool {
	return p.Name == nil && p.Description == nil && p.OriginCountryID == nil && p.VarietyID == nil &&
		p.ProcessingMethodID == nil && p.RoastLevel == nil && !p.ClearRoastLevel && p.FlavorNotes == nil &&
		!p.ClearVariety && p.ImageURLs == nil && p.Producer == nil && p.Region == nil &&
		!p.SetAltitude && !p.SetBrewMethod && !p.SetHarvestYear
}

// validateVariantUpdate checks a partial variant update. At least one field
// must be set.
func validateVariantUpdate(in model.UpdateVariantInput) (store.UpdateVariantParams, error) {
	var p store.UpdateVariantParams
	if in.PriceTwd == nil && in.Stock == nil && in.IsAvailable == nil {
		return p, errBadInput("input", "nothing to update")
	}
	if in.ExpectedStock != nil {
		if in.Stock == nil {
			return p, errBadInput("expectedStock", "expectedStock only goes with a new stock")
		}
		if err := checkStock("expectedStock", *in.ExpectedStock); err != nil {
			return p, errBadInput("expectedStock", "expectedStock out of range")
		}
		p.ExpectedStock = in.ExpectedStock
	}
	if in.PriceTwd != nil {
		if err := checkPrice("priceTwd", *in.PriceTwd); err != nil {
			return p, err
		}
		price := int64(*in.PriceTwd)
		p.PriceTWD = &price
	}
	if in.Stock != nil {
		if err := checkStock("stock", *in.Stock); err != nil {
			return p, err
		}
		p.Stock = in.Stock
	}
	p.IsAvailable = in.IsAvailable
	return p, nil
}

// ownedVariant loads a variant and checks the viewer manages its coffee's shop.
// It also returns the shop's id, for shopWrite.
func (r *Resolver) ownedVariant(ctx context.Context, c *auth.Claims, variantID string) (*store.Variant, string, error) {
	if !isUUID(variantID) {
		return nil, "", errNotFound("variant")
	}
	v, err := r.Store.VariantByID(ctx, variantID)
	if errors.Is(err, store.ErrNotFound) {
		return nil, "", errNotFound("variant")
	}
	if err != nil {
		return nil, "", err
	}
	co, err := r.ownedCoffee(ctx, c, v.CoffeeID)
	if err != nil {
		// Another shop's hidden coffee is NOT_FOUND; say "variant", as for
		// an id that doesn't exist (#915).
		var ae *apiError
		if errors.As(err, &ae) && ae.code == CodeNotFound {
			return nil, "", errNotFound("variant")
		}
		return nil, "", err
	}
	return v, co.ShopID, nil
}

// validateCoords refuses coordinates out of range, and NaN (#549): gqlgen parses the
// JSON string "NaN" as a Float, every comparison with NaN is false, and the DB CHECK
// from migration 003 would then fail the update as INTERNAL instead of a field error.
func validateCoords(lat, lng *float64) error {
	if lat != nil && (math.IsNaN(*lat) || *lat < -90 || *lat > 90) {
		return errBadInput("lat", "lat must be between -90 and 90")
	}
	if lng != nil && (math.IsNaN(*lng) || *lng < -180 || *lng > 180) {
		return errBadInput("lng", "lng must be between -180 and 180")
	}
	return nil
}

// locationUpdate checks that a shop's location changes as a whole (#295):
// lat and lng together, or clearLocation alone. It reports whether to clear.
func locationUpdate(lat, lng *float64, clear *bool) (bool, error) {
	if (lat == nil) != (lng == nil) {
		return false, errBadInput("lng", "lat and lng must be set together")
	}
	if clear == nil || !*clear {
		return false, nil
	}
	if lat != nil {
		return false, errBadInput("clearLocation", "clearLocation can't be combined with lat / lng")
	}
	return true, nil
}

// validateRefs checks optional curated reference IDs exist. Nil IDs are skipped.
// Each ID that passes is rewritten in place to its canonical spelling, so the
// caller stores what the API emits (#950); unknown ones are left as given.
func (r *Resolver) validateRefs(ctx context.Context, originID, varietyID, methodID *string) error {
	refs, err := r.refs.get(ctx)
	if err != nil {
		return err
	}
	if originID != nil {
		id := canonicalUUID(*originID)
		if _, ok := refs.originBy[id]; !ok {
			return errBadInput("originCountryId", "unknown origin country")
		}
		*originID = id
	}
	if varietyID != nil {
		id := canonicalUUID(*varietyID)
		if _, ok := refs.varietyBy[id]; !ok {
			return errBadInput("varietyId", "unknown coffee variety")
		}
		*varietyID = id
	}
	if methodID != nil {
		id := canonicalUUID(*methodID)
		if _, ok := refs.methodBy[id]; !ok {
			return errBadInput("processingMethodId", "unknown processing method")
		}
		*methodID = id
	}
	return nil
}

// storeSort maps the public sort enum onto the store's (nil = newest first).
func storeSort(s *model.CoffeeSort) (store.CoffeeSort, error) {
	if s == nil {
		return store.SortNewest, nil
	}
	switch *s {
	case model.CoffeeSortNewest:
		return store.SortNewest, nil
	case model.CoffeeSortPriceAsc:
		return store.SortPriceAsc, nil
	case model.CoffeeSortPriceDesc:
		return store.SortPriceDesc, nil
	case model.CoffeeSortMostDiscussed:
		return store.SortMostDiscussed, nil
	case model.CoffeeSortMostSaved:
		return store.SortMostSaved, nil
	case model.CoffeeSortShopOrder:
		return store.SortShopOrder, nil
	}
	return store.SortNewest, errBadInput("sort", "invalid sort")
}

// checkLineup reports whether want (a reorder request) is exactly the shop's
// coffees in have: same IDs, each once, nothing missing or extra.
func checkLineup(have, want []string) error {
	if len(want) != len(have) {
		return errBadInput("coffeeIds", "list every coffee of the shop exactly once")
	}
	owned := make(map[string]bool, len(have))
	for _, id := range have {
		owned[id] = true
	}
	seen := make(map[string]bool, len(want))
	for _, id := range want {
		id = canonicalUUID(id) // have holds stored (canonical) IDs (#401)
		if !owned[id] || seen[id] {
			return errBadInput("coffeeIds", "list every coffee of the shop exactly once")
		}
		seen[id] = true
	}
	return nil
}

// storeShopSort maps the public shop sort to the store's whitelisted order.
func storeShopSort(s *model.ShopSort) (store.ShopSort, error) {
	if s == nil {
		return store.ShopSortNewest, nil
	}
	switch *s {
	case model.ShopSortNewest:
		return store.ShopSortNewest, nil
	case model.ShopSortName:
		return store.ShopSortName, nil
	case model.ShopSortMostCoffees:
		return store.ShopSortMostCoffees, nil
	case model.ShopSortMostFollowed:
		return store.ShopSortMostFollowed, nil
	}
	return store.ShopSortNewest, errBadInput("sort", "invalid sort")
}

const (
	maxSearchLen = 100
	// maxSlugLen / maxCityLen: the longest slug and city the API stores, so
	// longer lookups are refused before SQL (#283).
	maxSlugLen     = 48
	maxCityLen     = 40
	maxSearchTerms = 8
)

// searchTerms splits a search string into its whitespace-separated words
// (nil for a blank one). Duplicates are dropped case-insensitively; the caps
// keep a query from turning into dozens of ILIKE scans.
//
// Words are NFC-composed, not folded: a paste may carry a combining accent
// that the stored "Nariño" doesn't. The store looks for each word's NFKC fold
// too (search.Spellings), so the full-width "Ｇｕｊｉ" a zh-TW IME types finds
// "Guji" (#521) while "92℃" still finds the "92℃" a seller typed (#1082).
func searchTerms(s string) ([]string, error) {
	s = strings.TrimSpace(strings.Map(dropFormatRune, norm.NFC.String(s)))
	if utf8.RuneCountInString(s) > maxSearchLen {
		return nil, errBadInput("search", fmt.Sprintf("search must be at most %d characters", maxSearchLen))
	}
	var out []string
	seen := map[string]bool{}
	for _, w := range strings.Fields(s) {
		k := strings.ToLower(norm.NFKC.String(w))
		if seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, w)
	}
	if len(out) > maxSearchTerms {
		return nil, errBadInput("search", fmt.Sprintf("search may have at most %d words", maxSearchTerms))
	}
	return out, nil
}

// filterText cleans an exact-match filter value (flavorNote, city) the way
// stored text is cleaned: format characters dropped as in searchTerms, trimmed
// and NFC-composed as cleanTextMode stores it (#1026), so a decomposed "Cafe\u0301"
// or a pasted zero-width space still matches (#1029). Blank means no filter.
func filterText(s string) *string {
	s = norm.NFC.String(strings.TrimSpace(strings.Map(dropFormatRune, s)))
	if s == "" {
		return nil
	}
	return &s
}

// boundedFilterText is filterText plus a length cap measured on the cleaned
// value, as stored text is measured (#1041): a stored 30-character note sent
// decomposed, or with spaces / a zero-width space around it, still matches.
func boundedFilterText(field, s string, max int) (*string, error) {
	out := filterText(s)
	if out != nil && utf8.RuneCountInString(*out) > max {
		return nil, errBadInput(field, fmt.Sprintf("%s must be at most %d characters", field, max))
	}
	return out, nil
}

// dropFormatRune removes format (Cf) characters other than the zero-width
// joiner from a search: a zero-width space or bidi mark pasted with a word can
// match nothing, because stored text refuses them (badTextRune), and a lone
// U+FEFF would be a word of its own (#1018).
func dropFormatRune(r rune) rune {
	if r != '\u200d' && unicode.Is(unicode.Cf, r) {
		return -1
	}
	return r
}

// coffeeSearchTerms is searchTerms for the coffee search, where synonyms
// apply: adjacent words spelling a multi-word synonym ("Costa Rica") become one
// term, so its other names match (#354).
func coffeeSearchTerms(s string) ([]string, error) {
	words, err := searchTerms(s)
	if err != nil || words == nil {
		return words, err
	}
	return search.Phrases(words), nil
}

// expandSearch returns each search word's alternatives as the coffee search
// matches them (search.Expand); never nil, so a blank query is []. The folded
// word comes first ("Ｇｕｊｉ" as "Guji"), as before #1082; after the
// alternatives come the other spellings the store also looks for
// (search.Spellings of the word as typed and of each synonym: "92℃",
// "黑糖（焦香）"), so the card's "Matched" line can find a match made only
// through one of them (#1086).
func expandSearch(words []string) [][]string {
	out := make([][]string, 0, len(words))
	for _, w := range words {
		alts := search.Expand(norm.NFKC.String(w))
		seen := make(map[string]bool, len(alts))
		for _, a := range alts {
			seen[a] = true
		}
		list := alts
		for i, a := range alts {
			src := a
			if i == 0 {
				src = w // the store searches the word as typed (searchAlternatives)
			}
			for _, s := range search.Spellings(src) {
				if !seen[s] {
					seen[s] = true
					list = append(list, s)
				}
			}
		}
		out = append(out, list)
	}
	return out
}

// storeFilter converts and validates the public coffee filter. Only published
// coffees are ever returned through it.
func storeFilter(f *model.CoffeeFilter) (store.CoffeeFilter, error) {
	var out store.CoffeeFilter
	if f == nil {
		return out, nil
	}
	// A slice, not a map: with several malformed ids the error always names the
	// first in this order, whatever Go's map order would be (#458).
	for _, ref := range []struct {
		field string
		id    *string
	}{
		{"originCountryId", f.OriginCountryID},
		{"varietyId", f.VarietyID},
		{"processingMethodId", f.ProcessingMethodID},
	} {
		if ref.id != nil {
			if err := requireUUID(ref.field, *ref.id); err != nil {
				return out, err
			}
		}
	}
	out.OriginCountryID, out.VarietyID, out.ProcessingMethodID = f.OriginCountryID, f.VarietyID, f.ProcessingMethodID
	if f.RoastLevel != nil {
		if !f.RoastLevel.IsValid() {
			return out, errBadInput("roastLevel", "invalid roast level")
		}
		rl := string(*f.RoastLevel)
		out.RoastLevel = &rl
	}
	if f.FlavorNote != nil {
		var err error
		if out.FlavorNote, err = boundedFilterText("flavorNote", *f.FlavorNote, maxFlavorNoteLen); err != nil {
			return out, err
		}
	}
	if f.Search != nil {
		terms, err := coffeeSearchTerms(*f.Search)
		if err != nil {
			return out, err
		}
		out.SearchTerms = terms
	}
	if f.MinPriceTwd != nil {
		if *f.MinPriceTwd < 0 {
			return out, errBadInput("minPriceTwd", "minPriceTwd must not be negative")
		}
		v := clampPriceFilter(*f.MinPriceTwd)
		out.MinPriceTWD = &v
	}
	if f.MaxPriceTwd != nil {
		if *f.MaxPriceTwd < 0 {
			return out, errBadInput("maxPriceTwd", "maxPriceTwd must not be negative")
		}
		v := clampPriceFilter(*f.MaxPriceTwd)
		out.MaxPriceTWD = &v
	}
	if f.InStock != nil {
		// true: buyable now; false: sold out (the shop page's archive, #163).
		out.InStock, out.SoldOut = *f.InStock, !*f.InStock
	}
	if f.BrewMethod != nil {
		if !f.BrewMethod.IsValid() {
			return out, errBadInput("brewMethod", "invalid brew method")
		}
		out.BrewMethods = brewMethodsMatching(*f.BrewMethod)
	}
	if f.MinHarvestYear != nil {
		// Not capped at the current year: asking for next year's crop is just
		// an empty list, not a mistake.
		if y := *f.MinHarvestYear; y < minHarvestYear || y > maxHarvestYear {
			return out, errBadInput("minHarvestYear", fmt.Sprintf("minHarvestYear must be %d–%d", minHarvestYear, maxHarvestYear))
		}
		out.MinHarvestYear = f.MinHarvestYear
	}
	if f.MinAltitudeM != nil {
		if m := *f.MinAltitudeM; m < 0 || m > maxAltitudeM {
			return out, errBadInput("minAltitudeM", fmt.Sprintf("minAltitudeM must be 0–%d", maxAltitudeM))
		}
		out.MinAltitudeM = f.MinAltitudeM
	}
	if out.MinPriceTWD != nil && out.MaxPriceTWD != nil && *out.MinPriceTWD > *out.MaxPriceTWD {
		return out, errBadInput("minPriceTwd", "minPriceTwd must not exceed maxPriceTwd")
	}
	return out, nil
}

// toShopPin maps a store pin to the GraphQL type. A coordinate pair is only
// exposed when both halves are present and in range: half a location (or a
// corrupt one) cannot be plotted, so the map lists such shops without a pin.
func toShopPin(p *store.ShopPin) *model.ShopPin {
	out := &model.ShopPin{ID: p.ID, Slug: p.Slug, Name: p.Name, City: p.City}
	if p.Lat != nil && p.Lng != nil && validateCoords(p.Lat, p.Lng) == nil {
		out.Lat, out.Lng = p.Lat, p.Lng
	}
	return out
}

// MaxCoffeesPerShop caps a shop's coffees, drafts included (#213), so one
// account can't flood the catalogue. A seller who reaches it deletes drafts
// first. checkCoffeeCap answers early, before the input is validated;
// checkCoffeeCapTx repeats the count under the shop's row lock in the insert's
// transaction, so concurrent creates can't overshoot (#295).
const MaxCoffeesPerShop = 200

// checkCoffeeCap refuses a new coffee when the shop already has the maximum.
func (r *Resolver) checkCoffeeCap(ctx context.Context, shopID string) error {
	return coffeeCapErr(r.Store.CountShopCoffees(ctx, shopID))
}

// checkCoffeeCapTx is checkCoffeeCap inside the creating transaction: it
// locks the shop row first, so creates in one shop take turns.
func checkCoffeeCapTx(ctx context.Context, tx *store.Store, shopID string) error {
	return coffeeCapErr(tx.LockShopCoffeeCount(ctx, shopID))
}

func coffeeCapErr(n int, err error) error {
	if err != nil {
		return err
	}
	if n >= MaxCoffeesPerShop {
		return errLimitReached("coffees", fmt.Sprintf("a shop can list at most %d coffees", MaxCoffeesPerShop))
	}
	return nil
}

// errMissingReference maps a foreign-key refusal on a viewer's insert (a
// comment, save or follow): the viewer's own row gone (the account was
// deleted mid-request) is UNAUTHENTICATED; the target gone (the coffee or
// shop was deleted between the lookup and the insert) is NOT_FOUND, so the
// client doesn't sign out over someone else's delete (#658).
func errMissingReference(err error, what string) error {
	if strings.HasSuffix(store.ViolatedConstraint(err), "_user_id_fkey") {
		return errUnauthenticated()
	}
	return errNotFound(what)
}

// createShopConflict names the field a refused createShop conflicts on. A
// retried or double-submitted request violates both the slug and the owner
// index, and Postgres reports the slug one, so the owner is checked first:
// the seller who already has a shop is told so (and the frontend reloads it,
// #392) instead of hearing their own shop's URL is taken (#859).
func createShopConflict(ctx context.Context, st *store.Store, userID string, err error) error {
	if store.ViolatedConstraint(err) == "shops_owner_id_key" {
		return errConflict("owner", "you already have a shop")
	}
	if _, ownErr := st.ShopByOwner(ctx, userID); ownErr == nil {
		return errConflict("owner", "you already have a shop")
	} else if !errors.Is(ownErr, store.ErrNotFound) {
		return ownErr
	}
	return errConflict("slug", "this shop URL is already taken")
}
