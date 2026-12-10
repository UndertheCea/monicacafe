// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./internal/search

package search

import (
	"strings"
	"testing"
	"unicode/utf8"
)

var searchSeeds = []string{"", "kenya", "肯亞", "肯ya", "Costa Rica", "ＥＴＨＩＯＰＩＡ", "衣索比亞", "  ", "耶加雪菲 Yirgacheffe", "咖啡豆", "\xff\xfe", "a\u0000b", "İstanbul", "ÀÉÎ", "Geisha 藝妓"}

func FuzzTraditional(f *testing.F) {
	for _, s := range searchSeeds {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		got := Traditional(s)
		if utf8.ValidString(s) && !utf8.ValidString(got) {
			t.Fatalf("Traditional(%q) = %q is not valid UTF-8", s, got)
		}
		if again := Traditional(got); again != got {
			t.Fatalf("Traditional not idempotent: %q -> %q -> %q", s, got, again)
		}
	})
}

func FuzzKey(f *testing.F) {
	for _, s := range searchSeeds {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		if !utf8.ValidString(s) {
			t.Skip("GraphQL strings are valid UTF-8; key is not idempotent on invalid bytes (NFKD leaves them, ToLower then changes the next rune)")
		}
		k := key(s)
		if again := key(k); again != k {
			t.Fatalf("key not idempotent: %q -> %q -> %q", s, k, again)
		}
	})
}

func FuzzExpand(f *testing.F) {
	for _, s := range searchSeeds {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, w string) {
		out := Expand(w)
		if len(out) == 0 || out[0] != w {
			t.Fatalf("Expand(%q) = %q: input word must come first", w, out)
		}
		if len(out) > MaxAlternatives {
			t.Fatalf("Expand(%q) returned %d > MaxAlternatives", w, len(out))
		}
		seen := map[string]bool{}
		for _, a := range out {
			l := strings.ToLower(a)
			if seen[l] {
				t.Fatalf("Expand(%q) = %q has a case-insensitive duplicate %q", w, out, a)
			}
			seen[l] = true
		}
	})
}

func FuzzPhrases(f *testing.F) {
	f.Add("")
	f.Add("Costa Rica")
	f.Add("肯亞 AA 水洗")
	f.Add("costa rica el salvador")
	f.Add("ＣＯＳＴＡ ＲＩＣＡ")
	f.Add("  a   b  ")
	f.Fuzz(func(t *testing.T, s string) {
		Phrases(strings.Split(s, " "))
		Phrases(strings.Fields(s))
		Phrases(nil)
	})
}
