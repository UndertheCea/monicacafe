package search

import (
	"slices"
	"testing"
)

func TestFullWidthPunct(t *testing.T) {
	tests := []struct{ in, want string }{
		{"黑糖(焦香)", "黑糖（焦香）"},
		{"好豆!", "好豆！"},
		{"a,b;c:d?", "a，b；c：d？"},
		{"Yirga-Cheffe", "Yirga－Cheffe"},
		{"Guji", ""},
		{"水洗", ""},
		{"", ""},
		{"~%_\\", "～％＿＼"},
	}
	for _, tc := range tests {
		t.Run(tc.in, func(t *testing.T) {
			if got := FullWidthPunct(tc.in); got != tc.want {
				t.Fatalf("FullWidthPunct(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestSpellings(t *testing.T) {
	tests := []struct {
		in   string
		want []string
	}{
		{"Guji", []string{"Guji"}},
		{"Ｇｕｊｉ", []string{"Guji", "Ｇｕｊｉ"}},
		{"Narin\u0303o", []string{"Nari\u00f1o"}},
		{"黑糖(焦香)", []string{"黑糖(焦香)", "黑糖（焦香）"}},
		{"黑糖（焦香）", []string{"黑糖(焦香)", "黑糖（焦香）"}},
		// Compatibility characters stay as typed as well (#1082).
		{"92℃", []string{"92°C", "92℃"}},
		{"春…", []string{"春...", "春．．．", "春…"}},
		{"藝伎Ⅱ", []string{"藝伎II", "藝伎Ⅱ"}},
		{"①號豆", []string{"1號豆", "①號豆"}},
		{"ｓｌ２８（批次）", []string{"sl28(批次)", "sl28（批次）", "ｓｌ２８（批次）"}},
	}
	for _, tc := range tests {
		t.Run(tc.in, func(t *testing.T) {
			if got := Spellings(tc.in); !slices.Equal(got, tc.want) {
				t.Fatalf("Spellings(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}
