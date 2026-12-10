// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./internal/platform/money

package money

import (
	"encoding/json"
	"testing"
)

func FuzzUnmarshalGQL(f *testing.F) {
	for _, s := range []string{"", "0", "1280", "-1", "10000000", "10000001", "1.5", "1e3", "９９", "NT$100", "9223372036854775807", "9223372036854775808", "-9223372036854775808", " 5", "0x10", "٣"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		for _, v := range []any{s, json.Number(s)} {
			var m TWD
			if err := m.UnmarshalGQL(v); err == nil && (m < 0 || m > Max) {
				t.Fatalf("UnmarshalGQL(%#v) accepted %d outside 0..%d", v, m, Max)
			}
		}
	})
}
