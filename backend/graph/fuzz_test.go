// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./graph

package graph

import (
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"
)

var graphSeeds = []string{"", " ", "Moni Cafe", "莫妮咖啡 Ethiopia 衣索比亞", "ＭＯＮＩ　ＣＡＦＥ", "a\r\nb\r\n", "  trim me  ", "​zero‍", "x@y.com", "ＪＯＨＮ＠Ｅｘａｍｐｌｅ．ｃｏｍ", "john@example.com", "é@x.com", "a@1.2.3.4", "-", "--a--b--", "\xff\xfe", "tab\there", "blueberry,，、jasmine", "花香、柑橘，莓果", "\u0000"}

func FuzzCleanTextMode(f *testing.F) {
	for _, s := range graphSeeds {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		for _, multi := range []bool{false, true} {
			got, err := cleanTextMode("f", s, 0, 500, multi)
			if err != nil {
				continue
			}
			if !utf8.ValidString(got) {
				t.Fatalf("cleanTextMode(%q, multiline=%v) = %q is not valid UTF-8", s, multi, got)
			}
			if got != strings.TrimSpace(got) {
				t.Fatalf("cleanTextMode(%q, multiline=%v) = %q is not trimmed", s, multi, got)
			}
			again, err := cleanTextMode("f", got, 0, 500, multi)
			if err != nil || again != got {
				t.Fatalf("cleanTextMode not idempotent (multiline=%v): %q -> %q -> %q (%v)", multi, s, got, again, err)
			}
		}
	})
}

func FuzzSlugify(f *testing.F) {
	for _, s := range graphSeeds {
		f.Add(s)
	}
	f.Add(strings.Repeat("a", 200))
	f.Add(strings.Repeat("ab-", 40))
	f.Fuzz(func(t *testing.T, s string) {
		got := slugify(s)
		if !slugRe.MatchString(got) || len(got) > 60 {
			t.Fatalf("slugify(%q) = %q (len %d) breaks the slug shape", s, got, len(got))
		}
	})
}

func FuzzNormalisers(f *testing.F) {
	for _, s := range graphSeeds {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		if got, err := normaliseShopSlug(s); err == nil {
			if again, err := normaliseShopSlug(got); err != nil || again != got {
				t.Fatalf("normaliseShopSlug not idempotent: %q -> %q -> %q (%v)", s, got, again, err)
			}
		}
		if got, err := normaliseEmail(s); err == nil {
			if again, err := normaliseEmail(got); err != nil || again != got {
				t.Fatalf("normaliseEmail not idempotent: %q -> %q -> %q (%v)", s, got, again, err)
			}
		}
		if got, err := normaliseNewEmail(s); err == nil {
			if again, err := normaliseNewEmail(got); err != nil || again != got {
				t.Fatalf("normaliseNewEmail not idempotent: %q -> %q -> %q (%v)", s, got, again, err)
			}
		}
		notes := strings.FieldsFunc(s, func(r rune) bool { return strings.ContainsRune(flavorNoteSeparators, r) })
		if got, err := cleanFlavorNotes(notes); err == nil {
			again, err := cleanFlavorNotes(got)
			if err != nil || !reflect.DeepEqual(again, got) {
				t.Fatalf("cleanFlavorNotes not idempotent: %q -> %q -> %q (%v)", notes, got, again, err)
			}
		}
		cleanProvenanceText("origin", s)
	})
}
