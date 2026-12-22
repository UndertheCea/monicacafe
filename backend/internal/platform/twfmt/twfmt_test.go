package twfmt

import "testing"

func TestTwfmt(t *testing.T) {
	if !IsMobile("0912345678") || IsMobile("0212345678") || IsMobile("091234567") {
		t.Fatal("mobile")
	}
	if !IsPostalCode("100") || !IsPostalCode("10058") || !IsPostalCode("100583") || IsPostalCode("1005") {
		t.Fatal("postal")
	}
	if !IsCVSStoreID("131386") || IsCVSStoreID("1313") {
		t.Fatal("cvs")
	}
	if !IsTaxID("04595257") || IsTaxID("04595258") || IsTaxID("1234") {
		t.Fatal("taxid")
	}
}

func TestFoldEmail(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"  Owner@Example.COM ", "owner@example.com"},
		{"ｊｏｈｎ＠ｅｘａｍｐｌｅ．ｃｏｍ", "john@example.com"},
		{"a@x.com\u200b", "a@x.com"},
		{"\ufeffa@x.com", "a@x.com"},
		{"a\u200e@x.com", "a@x.com"},
		{"\u2060 a@x.com", "a@x.com"},
		{"", ""},
	} {
		if got := FoldEmail(c.in); got != c.want {
			t.Errorf("FoldEmail(%q) = %q, want %q", c.in, got, c.want)
		}
		if got := FoldEmail(c.want); got != c.want {
			t.Errorf("FoldEmail(%q) not a fixed point: %q", c.want, got)
		}
	}
}
