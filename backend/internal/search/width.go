package search

import (
	"strings"

	"golang.org/x/text/unicode/norm"
)

// FullWidthPunct returns s with its ASCII punctuation written in full-width
// form ("黑糖(焦香)" → "黑糖（焦香）"), or "" when s has none. Search words are
// NFKC-folded (#521), which turns a zh-TW IME's full-width punctuation into
// ASCII, but stored text is kept as the seller typed it, so the search also
// tries this spelling (#861). Letters and digits keep their width: full-width
// Latin in stored text is rare, punctuation in zh-TW text is the norm.
func FullWidthPunct(s string) string {
	if !strings.ContainsFunc(s, isASCIIPunct) {
		return ""
	}
	return strings.Map(func(r rune) rune {
		if isASCIIPunct(r) {
			return r - '!' + '！' // U+0021–U+007E ↔ U+FF01–U+FF5E
		}
		return r
	}, s)
}

func isASCIIPunct(r rune) bool {
	return r >= '!' && r <= '~' && !(r >= '0' && r <= '9') && !(r >= 'a' && r <= 'z') && !(r >= 'A' && r <= 'Z')
}

// Spellings returns the ways one search term is looked for in stored text,
// distinct and in this order: its NFKC fold, which turns a zh-TW IME's
// full-width "Ｇｕｊｉ" into the stored "Guji" (#521); that fold with its ASCII
// punctuation full-width (#861); and the term as typed, when the fold changed
// it. Stored text is only NFC-composed, so "92℃", "春…", "藝伎Ⅱ" and "①號豆"
// are kept as sellers typed them, and their folds ("92°C", "春...", "藝伎II",
// "1號豆") alone never match them (#1082).
func Spellings(term string) []string {
	fold := norm.NFKC.String(term)
	out := []string{fold}
	if wide := FullWidthPunct(fold); wide != "" {
		out = append(out, wide)
	}
	if raw := norm.NFC.String(term); raw != fold && raw != out[len(out)-1] {
		out = append(out, raw)
	}
	return out
}
