package twfmt

import "testing"

func TestIsReservedDisplayName(t *testing.T) {
	tests := []struct {
		in   string
		want bool
	}{
		{"Admin", true},
		{"ＡＤＭＩＮ", true},
		{"a d m i n", true},
		{"Moni Cafe 客服", true},
		{"monicafe", true},
		{"MoniCafe_Official", true},
		{"管理員小明", true},
		{"官方帳號", true},
		{"Support Team", true},
		{"Site-Staff", true},
		{"Moderator", true},
		{"小明", false},
		{"Coffee Lover", false},
		{"手沖愛好者", false},
		{"Moni", false},
		{"TheAdmin", true},
		{"admin01", true},
		{"Admins", true},
		{"a d m i n team", true},
		{"Ａｄｍｉｎ", true},
		{"STAFF", true},
		// #1017: accented spellings (NFKC composes them, so the mark stayed).
		{"Moni Café", true},
		{"MoniCafé", true},
		{"Monica Café", true},
		{"Adḿin", true},
		{"Offícial", true},
		{"Suppórt", true},
		{"Stáff", true},
		{"Moderatör", true},
		{"Оffíciаl", true},
		{"Café Lover", false},
		{"Bädminton Lover", false},
		{"Stàfford", false},
		// #396: staff words inside other words are fine.
		{"Badminton Lover", false},
		{"Stafford", false},
		{"Supporter Sam", false},
		{"Unofficial Joe", false},
		{"Ad min", false},
		// #420: Cyrillic / Greek look-alikes fold to Latin first.
		{"Аdmin", true},
		{"Оfficial", true},
		{"Suрport", true},
		{"ΑDΜΙΝ", true},
		{"Stаff", true},
		{"Мoni Cаfe", true},
		{"Наташа", false},
		{"Γιώργος", false},
		{"Иван Петров", false},
		// #934: invisible joiners and marks don't split a word; simplified 管理员.
		{"Ad\u200dmin", true},
		{"Sta\u200dff", true},
		{"Adm\u034fin", true},
		{"Offi\ufe0fcial", true},
		{"Mod\u20dderator", true},
		{"管理员", true},
		{"Badmi\u200dnton", false},
		{"Staff\u0301ord", false},
	}
	for _, tc := range tests {
		if got := IsReservedDisplayName(tc.in); got != tc.want {
			t.Errorf("IsReservedDisplayName(%q) = %v, want %v", tc.in, got, tc.want)
		}
	}
}

func TestHasBlankLookingRune(t *testing.T) {
	for _, tc := range []struct {
		in   string
		want bool
	}{{"ㅤ", true}, {"a⠀b", true}, {"ᅟ", true}, {"ᅠ", true}, {"ﾠ", true}, {"小明", false}, {"Moni", false}} {
		if got := HasBlankLookingRune(tc.in); got != tc.want {
			t.Errorf("HasBlankLookingRune(%q) = %v", tc.in, got)
		}
	}
}
