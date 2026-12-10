// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./internal/platform/twfmt

package twfmt

import "testing"

func FuzzValidators(f *testing.F) {
	for _, s := range []string{"", "0912345678", "０９１２３４５６７８", "106", "1060", "10600", "106001", "F12345", "12345678", "04595257", "王小明 0912-345-678", "line: @moni", "a@b.com", "管理員", "admin", "ａｄｍｉｎ", "​", "ㅤ", "\xff", "ＬＩＮＥ ID 0912 345 678"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		ContainsContactInfo(s)
		HasBlankLookingRune(s)
		IsReservedDisplayName(s)
		IsMobile(s)
		IsCVSStoreID(s)
		IsTaxID(s)
		if len(s) == 4 && IsPostalCode(s) {
			t.Fatalf("IsPostalCode(%q) accepted a 4-digit string", s)
		}
		IsPostalCode(s)
	})
}
