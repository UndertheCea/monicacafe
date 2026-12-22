package mediaclean

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/storage"
)

func key(prefix string, n int) string {
	return prefix + "0b6f9a5e-3c1d-4e2f-9a8b-7c6d5e4f3a2b/img-" + fmt.Sprintf("%024x", n) + ".jpg"
}

type fakeBucket struct {
	pages   map[string][][]storage.Object // prefix → pages
	deleted []string
	failOn  string
	listErr error
	events  *[]string
}

func (b *fakeBucket) ListObjects(_ context.Context, prefix, token string) ([]storage.Object, string, error) {
	*b.events = append(*b.events, "list")
	if b.listErr != nil {
		return nil, "", b.listErr
	}
	pages := b.pages[prefix]
	i := 0
	if token != "" {
		i = int(token[0] - '0')
	}
	if i >= len(pages) {
		return nil, "", nil
	}
	next := ""
	if i+1 < len(pages) {
		next = string(rune('0' + i + 1))
	}
	return pages[i], next, nil
}

func (b *fakeBucket) DeleteObject(_ context.Context, k string) error {
	if k == b.failOn {
		return errors.New("boom")
	}
	b.deleted = append(b.deleted, k)
	return nil
}

// refsFrom answers Referenced from a fixed set of keys and logs each call.
func refsFrom(events *[]string, calls *[][]string, refd ...string) Referenced {
	return func(_ context.Context, keys []string) ([]string, error) {
		*events = append(*events, "refs")
		*calls = append(*calls, slices.Clone(keys))
		var out []string
		for _, k := range keys {
			if slices.Contains(refd, k) {
				out = append(out, k)
			}
		}
		return out, nil
	}
}

func TestSweep(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	old := now.Add(-48 * time.Hour)
	s0, s1, c0, c1 := key("shops/", 0), key("shops/", 1), key("coffees/", 2), key("coffees/", 3)
	pages := map[string][][]storage.Object{
		"shops/":   {{{Key: s0, LastModified: old}}, {{Key: s1, LastModified: old}}}, // two pages
		"coffees/": {{{Key: c0, LastModified: old}, {Key: c1, LastModified: now}}},
	}

	cases := []struct {
		name        string
		opts        Options
		failOn      string
		listErr     error
		wantDeleted []string
		want        Result
		wantErr     bool
	}{
		{"deletes old unreferenced across pages", Options{MinAge: 24 * time.Hour}, "", nil,
			[]string{s0, c0}, Result{Scanned: 4, Orphans: 2, Deleted: 2, Referenced: 1}, false},
		{"cap per run: stops at the next orphan", Options{MinAge: 24 * time.Hour, MaxDeletes: 1}, "", nil,
			[]string{s0}, Result{Scanned: 4, Orphans: 2, Deleted: 1, Referenced: 1}, false},
		{"one failed delete doesn't stop the rest", Options{MinAge: 24 * time.Hour}, s0, nil,
			[]string{c0}, Result{Scanned: 4, Orphans: 2, Deleted: 1, Referenced: 1}, true},
		{"narrowed prefixes", Options{MinAge: 24 * time.Hour, Prefixes: []string{"shops/"}}, "", nil,
			[]string{s0}, Result{Scanned: 2, Orphans: 1, Deleted: 1, Referenced: 1}, false},
		{"listing error deletes nothing", Options{}, "", errors.New("down"), nil, Result{}, true},
	}
	for _, c := range cases {
		var events []string
		var calls [][]string
		b := &fakeBucket{pages: pages, failOn: c.failOn, listErr: c.listErr, events: &events}
		got, err := Sweep(context.Background(), b, refsFrom(&events, &calls, s1), now, c.opts)
		if (err != nil) != c.wantErr || got != c.want || !slices.Equal(b.deleted, c.wantDeleted) {
			t.Errorf("%s: got %+v deleted %v err %v; want %+v deleted %v", c.name, got, b.deleted, err, c.want, c.wantDeleted)
		}
		for _, call := range calls {
			if slices.Contains(call, c1) {
				t.Errorf("%s: a too-young object was sent to the reference check: %v", c.name, call)
			}
		}
	}
}

// TestSweepPagesThroughALargeBucket: a bucket of many pages is processed one
// page at a time (references are asked per page, never for the whole bucket),
// and an object referenced on a later page survives.
func TestSweepPagesThroughALargeBucket(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	old := now.Add(-48 * time.Hour)
	const perPage, nPages = 4, 5
	var pages [][]storage.Object
	var all []string
	for p := range nPages {
		var page []storage.Object
		for i := range perPage {
			k := key("shops/", p*perPage+i)
			page = append(page, storage.Object{Key: k, LastModified: old})
			all = append(all, k)
		}
		pages = append(pages, page)
	}
	kept := all[nPages*perPage-2] // on the last page
	var events []string
	var calls [][]string
	b := &fakeBucket{pages: map[string][][]storage.Object{"shops/": pages}, events: &events}
	got, err := Sweep(context.Background(), b, refsFrom(&events, &calls, kept), now, Options{MinAge: time.Hour, Prefixes: []string{"shops/"}})
	if err != nil {
		t.Fatal(err)
	}
	want := Result{Scanned: nPages * perPage, Orphans: nPages*perPage - 1, Deleted: nPages*perPage - 1, Referenced: 1}
	if got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
	// One check per page, then one re-check of the planned orphans before
	// deleting them (#645).
	if len(calls) != nPages+1 {
		t.Fatalf("%d reference checks, want one per page (%d) + one re-check", len(calls), nPages)
	}
	for i, call := range calls[:nPages] {
		if len(call) > perPage {
			t.Errorf("reference check %d held %d keys, more than a page", i, len(call))
		}
	}
	if slices.Contains(b.deleted, kept) {
		t.Errorf("referenced %s was deleted", kept)
	}
	// Listing and checking alternate: the second page is listed after the
	// first page's references were read.
	if want := []string{"list", "refs", "list", "refs"}; !slices.Equal(events[:4], want) {
		t.Errorf("events start %v, want %v", events[:4], want)
	}
}

// TestSweepRechecksBeforeDeleting: an orphan a seller saves while the listing
// runs is found by the re-check and kept (#645); a failing re-check deletes
// nothing; the plan is re-checked in batches of deleteBatch.
func TestSweepRechecksBeforeDeleting(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	old := now.Add(-48 * time.Hour)
	const n = deleteBatch + 5
	var page []storage.Object
	var all []string
	for i := range n {
		k := key("coffees/", i)
		page = append(page, storage.Object{Key: k, LastModified: old})
		all = append(all, k)
	}
	refd := all[0] // referenced from the start, so Decide goes ahead
	savedLate := []string{all[3], all[n-1]}
	cases := []struct {
		name        string
		failRecheck bool
		wantDeleted int
		want        Result
		wantErr     bool
	}{
		{"saved during the listing survives", false, n - 3,
			Result{Scanned: n, Orphans: n - 1, Deleted: n - 3, Referenced: 1, Rescued: 2}, false},
		{"failed re-check deletes nothing", true, 0,
			Result{Scanned: n, Orphans: n - 1, Referenced: 1}, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var events []string
			var calls [][]string
			b := &fakeBucket{pages: map[string][][]storage.Object{"coffees/": {page}}, events: &events}
			listing := true
			refs := func(_ context.Context, keys []string) ([]string, error) {
				calls = append(calls, slices.Clone(keys))
				if listing {
					listing = false // the only page's check; the rest are re-checks
					return []string{refd}, nil
				}
				if c.failRecheck {
					return nil, errors.New("db down")
				}
				var out []string
				for _, k := range keys {
					if k == refd || slices.Contains(savedLate, k) {
						out = append(out, k)
					}
				}
				return out, nil
			}
			got, err := Sweep(context.Background(), b, refs, now, Options{MinAge: time.Hour, Prefixes: []string{"coffees/"}})
			if (err != nil) != c.wantErr || got != c.want || len(b.deleted) != c.wantDeleted {
				t.Fatalf("got %+v deleted %d err %v; want %+v deleted %d", got, len(b.deleted), err, c.want, c.wantDeleted)
			}
			for _, k := range savedLate {
				if slices.Contains(b.deleted, k) {
					t.Errorf("%s was saved during the listing but deleted", k)
				}
			}
			if !c.failRecheck {
				if len(calls) != 3 || len(calls[1]) != deleteBatch || len(calls[2]) != n-1-deleteBatch {
					t.Errorf("re-check batches %d calls, sizes %d / %d", len(calls), len(calls[1]), len(calls[2]))
				}
			}
		})
	}
}

func TestSweepReferenceErrorDeletesNothing(t *testing.T) {
	var events []string
	b := &fakeBucket{pages: map[string][][]storage.Object{"shops/": {{{Key: key("shops/", 0), LastModified: time.Unix(0, 0)}}}}, events: &events}
	_, err := Sweep(context.Background(), b, func(context.Context, []string) ([]string, error) { return nil, errors.New("db down") }, time.Now(), Options{})
	if err == nil || len(b.deleted) != 0 {
		t.Fatalf("err %v, deleted %v", err, b.deleted)
	}
}

// TestDecide: the safety catch as a pure function of the listing's counts.
func TestDecide(t *testing.T) {
	cases := []struct {
		name                         string
		scanned, candidates, orphans int
		images                       int // orphaned images; -1 = same as orphans
		maxFraction                  float64
		refuse                       bool
	}{
		{"nothing to delete", 100, 80, 0, -1, 0.2, false},
		{"empty bucket", 0, 0, 0, -1, 0.2, false},
		{"a few orphans of many", 1000, 900, 50, -1, 0.2, false},
		{"exactly at the limit", 100, 100, 20, -1, 0.2, false},
		{"just over the limit", 100, 100, 21, -1, 0.2, true},
		{"over the limit but a small run", 20, 20, 8, -1, 0.2, false},
		{"limit off", 1000, 1000, 600, -1, 0, false},
		{"database references nothing", 500, 500, 500, -1, 0, true},
		{"database references nothing, one old object", 3, 1, 1, -1, 0.2, true},
		{"nothing referenced, young objects not counted", 500, 400, 400, -1, 0.2, true},
		{"most references gone", 1000, 1000, 900, -1, 0.2, true},
		{"few old orphans, young objects keep the share low", 1000, 100, 15, -1, 0.2, false},
		// Three objects per image (original, mid, thumb): 4 of 15 photos removed
		// is 12 objects, a small run by images (#876).
		{"four photos with derivatives of fifteen", 45, 45, 12, 4, 0.2, false},
		{"many photos with derivatives, over the limit", 300, 300, 99, 33, 0.2, true},
	}
	for _, c := range cases {
		images := c.images
		if images < 0 {
			images = c.orphans
		}
		got := Decide(c.scanned, c.candidates, c.orphans, images, c.maxFraction)
		if (got != "") != c.refuse {
			t.Errorf("%s: Decide(%d, %d, %d, %v) = %q, refuse = %v", c.name, c.scanned, c.candidates, c.orphans, c.maxFraction, got, c.refuse)
		}
	}
}

// TestSweepSafety: a refused run deletes nothing and says why; a dry run
// counts what would go and deletes nothing.
func TestSweepSafety(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	old := now.Add(-48 * time.Hour)
	var objs []storage.Object
	for i := range 30 {
		objs = append(objs, storage.Object{Key: key("shops/", i), LastModified: old})
	}
	first := func(n int) []string {
		var r []string
		for i := range n {
			r = append(r, key("shops/", i))
		}
		return r
	}
	cases := []struct {
		name        string
		opts        Options
		refd        []string
		wantRefused bool
		wantDeleted int
		want        Result
	}{
		{"empty database", Options{MinAge: time.Hour, MaxFraction: 0.2}, nil, true, 0,
			Result{Scanned: 30, Orphans: 30}},
		{"too large a share", Options{MinAge: time.Hour, MaxFraction: 0.2}, first(2), true, 0,
			Result{Scanned: 30, Orphans: 28, Referenced: 2}},
		{"within the share", Options{MinAge: time.Hour, MaxFraction: 0.2}, first(25), false, 5,
			Result{Scanned: 30, Orphans: 5, Deleted: 5, Referenced: 25}},
		{"dry run still refuses a bad run", Options{MinAge: time.Hour, MaxFraction: 0.2, DryRun: true}, first(1), true, 0,
			Result{Scanned: 30, Orphans: 29, Referenced: 1, DryRun: true}},
		{"dry run of a good run deletes nothing", Options{MinAge: time.Hour, MaxFraction: 0.2, DryRun: true}, first(28), false, 0,
			Result{Scanned: 30, Orphans: 2, Referenced: 28, DryRun: true}},
	}
	for _, c := range cases {
		var events []string
		var calls [][]string
		b := &fakeBucket{pages: map[string][][]storage.Object{"shops/": {objs}}, events: &events}
		c.opts.Prefixes = []string{"shops/"}
		got, err := Sweep(context.Background(), b, refsFrom(&events, &calls, c.refd...), now, c.opts)
		if errors.Is(err, ErrRefused) != c.wantRefused || (got.Refused != "") != c.wantRefused {
			t.Errorf("%s: err %v, refused %q, want refused = %v", c.name, err, got.Refused, c.wantRefused)
		}
		got.Refused = ""
		if got != c.want || len(b.deleted) != c.wantDeleted {
			t.Errorf("%s: got %+v deleted %d; want %+v deleted %d", c.name, got, len(b.deleted), c.want, c.wantDeleted)
		}
	}
}

// TestSweepCountsImagesNotObjects: removing 4 of 15 photos leaves 12 orphaned
// objects (original, mid-size, thumbnail each), 27% of the listing; that is a
// small run by images, so the sweep deletes all 12 instead of refusing (#876).
func TestSweepCountsImagesNotObjects(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	old := now.Add(-48 * time.Hour)
	var page []storage.Object
	var refd, orphans []string
	for n := range 15 {
		orig := "coffees/0b6f9a5e-3c1d-4e2f-9a8b-7c6d5e4f3a2b/img-" + fmt.Sprintf("%024x", n) + "m.jpg"
		keys := []string{orig, storage.MidKey(orig), storage.ThumbKey(orig)}
		slices.Sort(keys) // a bucket lists in key order
		for _, k := range keys {
			page = append(page, storage.Object{Key: k, LastModified: old})
		}
		if n%4 == 1 { // 1, 5, 9, 13
			orphans = append(orphans, keys...)
		} else {
			// The real query matches by substring, so the original's stem (what
			// a derivative asks about) finds it too; the fake needs both.
			refd = append(refd, orig, storage.ReferenceKey(storage.ThumbKey(orig)))
		}
	}
	var events []string
	var calls [][]string
	opts := Options{MinAge: 24 * time.Hour, MaxFraction: 0.2, Prefixes: []string{"coffees/"}}
	b := &fakeBucket{pages: map[string][][]storage.Object{"coffees/": {page}}, events: &events}
	got, err := Sweep(context.Background(), b, refsFrom(&events, &calls, refd...), now, opts)
	if err != nil || got.Deleted != 12 || !slices.Equal(b.deleted, orphans) {
		t.Fatalf("got %+v err %v deleted %v; want 12 deleted: %v", got, err, b.deleted, orphans)
	}
	// Eleven photos removed of fifteen is over the limit and not a small run.
	b = &fakeBucket{pages: map[string][][]storage.Object{"coffees/": {page}}, events: &events}
	if _, err := Sweep(context.Background(), b, refsFrom(&events, &calls, refd[:8]...), now, opts); !errors.Is(err, ErrRefused) || len(b.deleted) != 0 {
		t.Fatalf("eleven of fifteen orphaned: err %v deleted %v, want ErrRefused and nothing deleted", err, b.deleted)
	}
}
