package search

import "strings"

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
