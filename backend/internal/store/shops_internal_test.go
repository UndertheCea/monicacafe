package store

import (
	"fmt"
	"testing"
)

func TestShopFilterWhere(t *testing.T) {
	city := "台北市"
	const pub = hasPublishedCoffee
	const term = "(s.name ILIKE ANY($%[1]d) OR s.description ILIKE ANY($%[1]d))"
	cases := []struct {
		name string
		f    ShopFilter
		want string
		args []any
	}{
		{"no filter: shops with a published coffee only", ShopFilter{}, " WHERE " + pub, nil},
		{"city", ShopFilter{City: &city}, " WHERE " + pub + " AND s.city = $1", []any{city}},
		{"one term, escaped", ShopFilter{SearchTerms: []string{"50%_"}}, " WHERE " + pub + " AND " + fmt.Sprintf(term, 1), []any{[]string{`%50\%\_%`, "%50％＿%"}}}, // + full-width (#861)
		{"city + two terms", ShopFilter{City: &city, SearchTerms: []string{"豆", "Roast"}},
			" WHERE " + pub + " AND s.city = $1 AND " + fmt.Sprintf(term, 2) + " AND " + fmt.Sprintf(term, 3),
			[]any{city, []string{"%豆%"}, []string{"%Roast%"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, args := tc.f.where()
			if got != tc.want || fmt.Sprint(args) != fmt.Sprint(tc.args) {
				t.Errorf("where() = %q %v, want %q %v", got, args, tc.want, tc.args)
			}
		})
	}
}
