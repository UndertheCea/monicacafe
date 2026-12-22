package search

import "testing"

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
