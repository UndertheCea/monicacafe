package search

import (
	"reflect"
	"strings"
	"testing"
)

func TestExpand(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want []string
	}{
		{"unknown word stays alone", "ristretto", []string{"ristretto"}},
		{"english finds chinese", "Yirgacheffe", []string{"Yirgacheffe", "Yirgachefe", "耶加雪菲", "耶加雪啡"}},
		{"case and punctuation ignored", "yirga-cheffe,", []string{"yirga-cheffe,", "Yirgacheffe", "Yirgachefe", "耶加雪菲", "耶加雪啡"}},
		{"chinese finds english", "瑰夏", []string{"瑰夏", "Geisha", "Gesha", "藝伎", "藝妓"}},
		{"alternative spelling", "gesha", []string{"gesha", "Geisha", "瑰夏", "藝伎", "藝妓"}},
		{"accents folded", "narino", []string{"narino", "Nariño", "納里尼奧", "娜玲珠"}},
		{"simplified folds to traditional and its group", "埃塞俄比亚", []string{"埃塞俄比亚", "埃塞俄比亞", "Ethiopia", "衣索比亞"}},
		{"simplified with no group still folds", "厌氧发酵", []string{"厌氧发酵", "厭氧發酵"}},
		{"mainland name of a country", "肯尼亚", []string{"肯尼亚", "肯尼亞", "Kenya", "肯亞"}},
		{"tasting note", "茉莉", []string{"茉莉", "Jasmine", "茉莉花"}},
		// #521: accents typed as combining marks fold like precomposed ones, and full-width Latin finds its group.
		{"combining accent folded", "Narin\u0303o", []string{"Narin\u0303o", "Nariño", "Narino", "納里尼奧", "娜玲珠"}},
		{"full-width latin", "Ｇｕｊｉ", []string{"Ｇｕｊｉ", "Guji", "古吉"}},
		{"other accents fold too", "Nyéri", []string{"Nyéri", "Nyeri", "涅里"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Expand(tc.in); !reflect.DeepEqual(got, tc.want) {
				t.Errorf("Expand(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

// TestTraditional covers the characters #1061 added: every one must fold, or a
// half-folded word (烏龙) matches neither spelling.
func TestTraditional(t *testing.T) {
	cases := []struct{ in, want string }{
		{"乌龙", "烏龍"},
		{"黄波旁", "黃波旁"},
		{"绿茶", "綠茶"},
		{"麦芽", "麥芽"},
		{"凤梨", "鳳梨"},
		{"枫糖浆", "楓糖漿"},
		{"饱满圆润", "飽滿圓潤"},
		{"顺滑丝绵", "順滑絲綿"},
		{"长尾韵", "長尾韻"},
		{"干净鲜明", "干淨鮮明"},
		{"体气华优", "體氣華優"},
		{"炼乳烟熏", "煉乳煙熏"},
		{"already 烏龍", "already 烏龍"},
	}
	for _, tc := range cases {
		if got := Traditional(tc.in); got != tc.want {
			t.Errorf("Traditional(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

// TestGroups keeps the table well-formed: no term in two groups (Expand would
// pick one silently), no group larger than the cap, no simplified characters
// left in a member (they could never match after folding).
func TestGroups(t *testing.T) {
	seen := map[string]int{}
	for i, g := range groups {
		if len(g) < 2 || len(g) > MaxAlternatives-1 {
			t.Errorf("group %d %q: %d members, want 2..%d", i, g, len(g), MaxAlternatives-1)
		}
		for _, term := range g {
			k := key(term)
			if k == "" {
				t.Errorf("group %d: %q has an empty key", i, term)
			}
			if j, ok := seen[k]; ok && j != i {
				t.Errorf("%q is in groups %d and %d", term, j, i)
			}
			seen[k] = i
			if Traditional(term) != term {
				t.Errorf("group %d: %q contains simplified characters", i, term)
			}
		}
	}
	for s, tr := range simplified {
		if s == tr {
			t.Errorf("simplified[%q] maps to itself", s)
		}
		if _, ok := simplified[tr]; ok {
			t.Errorf("simplified[%q] = %q, which is itself mapped", s, tr)
		}
	}
}

func TestExpandCap(t *testing.T) {
	for _, g := range groups {
		for _, term := range g {
			for _, w := range []string{term, strings.ToUpper(term) + "!"} {
				if n := len(Expand(w)); n > MaxAlternatives {
					t.Errorf("Expand(%q) has %d alternatives, cap %d", w, n, MaxAlternatives)
				}
			}
		}
	}
}

func TestPhrases(t *testing.T) {
	cases := []struct {
		name string
		in   []string
		want []string
	}{
		{"empty", nil, []string{}},
		{"single words stay", []string{"Geisha", "淺焙"}, []string{"Geisha", "淺焙"}},
		{"two words of one member join", []string{"Costa", "Rica"}, []string{"Costa Rica"}},
		{"case and position", []string{"淺焙", "costa", "RICA", "Geisha"}, []string{"淺焙", "costa RICA", "Geisha"}},
		{"reversed order is not the member", []string{"Rica", "Costa"}, []string{"Rica", "Costa"}},
		{"split spelling of a one-word member joins", []string{"Yirga", "Cheffe"}, []string{"Yirga Cheffe"}},
		{"half a member stays", []string{"Costa"}, []string{"Costa"}},
		{"two single-word members are not joined", []string{"Guji", "Geisha"}, []string{"Guji", "Geisha"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Phrases(tc.in); !reflect.DeepEqual(got, tc.want) {
				t.Errorf("Phrases(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
	if got := Expand("Costa Rica"); !reflect.DeepEqual(got, []string{"Costa Rica", "哥斯大黎加", "哥斯達黎加"}) {
		t.Errorf("Expand(Costa Rica) = %q", got)
	}
}
