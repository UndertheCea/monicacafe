package store

import (
	"reflect"
	"testing"
	"unicode/utf8"
)

func TestTruncateRunes(t *testing.T) {
	tests := []struct {
		name string
		in   string
		n    int
		want string
	}{
		{"ascii shorter", "abc", 5, "abc"},
		{"ascii exactly n", "abcde", 5, "abcde"},
		{"ascii n+1", "abcdef", 5, "abcde"},
		{"cjk exactly n", "台灣咖啡豆", 5, "台灣咖啡豆"},
		{"cjk n+1", "台灣咖啡豆好", 5, "台灣咖啡豆"},
		{"cjk shorter", "咖啡", 5, "咖啡"},
		{"mixed", "a咖b啡c", 3, "a咖b"},
		{"empty", "", 3, ""},
		{"n zero", "咖啡", 0, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := truncateRunes(tt.in, tt.n)
			if got != tt.want {
				t.Errorf("truncateRunes(%q, %d) = %q, want %q", tt.in, tt.n, got, tt.want)
			}
			if !utf8.ValidString(got) {
				t.Errorf("result %q is not valid UTF-8", got)
			}
			if utf8.RuneCountInString(got) > tt.n {
				t.Errorf("result has %d runes, want at most %d", utf8.RuneCountInString(got), tt.n)
			}
		})
	}
}

func TestAdminSearch(t *testing.T) {
	tests := []struct {
		name     string
		terms    []string
		wantSQL  string
		wantArgs []any
	}{
		{"nil", nil, "", nil},
		{"empty", []string{}, "", nil},
		{"one word", []string{"moni"},
			" WHERE (a ILIKE ANY($1) OR b ILIKE ANY($1))", []any{[]string{"%moni%"}}},
		{"two words", []string{"foo", "咖啡"},
			" WHERE (a ILIKE ANY($1) OR b ILIKE ANY($1)) AND (a ILIKE ANY($2) OR b ILIKE ANY($2))",
			[]any{[]string{"%foo%"}, []string{"%咖啡%"}}},
		{"percent", []string{"50%"},
			" WHERE (a ILIKE ANY($1) OR b ILIKE ANY($1))", []any{[]string{`%50\%%`, "%50％%"}}},
		{"underscore and backslash", []string{"a_b", `c\d`},
			" WHERE (a ILIKE ANY($1) OR b ILIKE ANY($1)) AND (a ILIKE ANY($2) OR b ILIKE ANY($2))",
			[]any{[]string{`%a\_b%`, "%a＿b%"}, []string{`%c\\d%`, "%c＼d%"}}},
		{"full-width punctuation (#903)", []string{"好豆(台中)"},
			" WHERE (a ILIKE ANY($1) OR b ILIKE ANY($1))", []any{[]string{"%好豆(台中)%", "%好豆（台中）%"}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sql, args := adminSearch(tt.terms, "a", "b")
			if sql != tt.wantSQL {
				t.Errorf("sql = %q, want %q", sql, tt.wantSQL)
			}
			if !reflect.DeepEqual(args, tt.wantArgs) {
				t.Errorf("args = %#v, want %#v", args, tt.wantArgs)
			}
		})
	}
}
