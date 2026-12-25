package graph

import "testing"

func TestNormaliseShopSlug(t *testing.T) {
	tests := []struct {
		in, want string
		ok       bool
	}{
		{"mountain-roast", "mountain-roast", true},
		{"  Mountain-Roast ", "mountain-roast", true},
		// #936: full-width input folds to ASCII.
		{"ｍｙ－ｓｈｏｐ", "my-shop", true},
		{"ＭＹ－ＳＨＯＰ１", "my-shop1", true},
		{"\u3000my-shop\u3000", "my-shop", true},
		{"ab", "", false},
		{"double--hyphen", "", false},
		{"-leading", "", false},
		{"咖啡店", "", false},
		{"my shop", "", false},
	}
	for _, tc := range tests {
		got, err := normaliseShopSlug(tc.in)
		if (err == nil) != tc.ok || got != tc.want {
			t.Errorf("normaliseShopSlug(%q) = %q, %v; want %q, ok=%v", tc.in, got, err, tc.want, tc.ok)
		}
	}
}
