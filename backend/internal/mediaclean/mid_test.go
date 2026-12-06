package mediaclean

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/storage"
)

// TestSweepMidSizes: a mid-size (#698) lives exactly as long as its original.
func TestSweepMidSizes(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	old := now.Add(-48 * time.Hour)
	mk := func(n int) string { return strings.Replace(key("shops/", n), ".jpg", "m.jpg", 1) }
	kept, gone := mk(1), mk(2)
	keptMid, goneMid := storage.MidKey(kept), storage.MidKey(gone)
	saved := []string{"http://localhost/media/" + kept}
	cases := []struct {
		name    string
		objects []storage.Object
		want    []string
	}{
		{"mid-size of a referenced original stays",
			[]storage.Object{{Key: kept, LastModified: old}, {Key: storage.ThumbKey(kept), LastModified: old}, {Key: keptMid, LastModified: old}}, nil},
		{"mid-size of an orphan goes with it",
			[]storage.Object{{Key: kept, LastModified: old}, {Key: gone, LastModified: old}, {Key: storage.ThumbKey(gone), LastModified: old}, {Key: goneMid, LastModified: old}},
			[]string{gone, storage.ThumbKey(gone), goneMid}},
		{"mid-size whose original is missing is an orphan",
			[]storage.Object{{Key: kept, LastModified: old}, {Key: goneMid, LastModified: old}}, []string{goneMid}},
		{"mid-size of a referenced original stays even when the original is not listed",
			[]storage.Object{{Key: keptMid, LastModified: old}}, nil},
	}
	for _, c := range cases {
		var events []string
		b := &fakeBucket{pages: map[string][][]storage.Object{"shops/": {c.objects}}, events: &events}
		refs := func(_ context.Context, keys []string) ([]string, error) {
			var out []string
			for _, k := range keys {
				if slices.ContainsFunc(saved, func(u string) bool { return strings.Contains(u, k) }) {
					out = append(out, k)
				}
			}
			return out, nil
		}
		_, err := Sweep(context.Background(), b, refs, now, Options{MinAge: 24 * time.Hour, Prefixes: []string{"shops/"}})
		if err != nil || !slices.Equal(b.deleted, c.want) {
			t.Errorf("%s: deleted %v (err %v), want %v", c.name, b.deleted, err, c.want)
		}
	}
}
