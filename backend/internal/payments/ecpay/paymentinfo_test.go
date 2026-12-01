package ecpay

import (
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
)

// infoForm is a PaymentInfoURL POST as ECPay sends it for an ATM account,
// signed for stage; mut changes it before signing.
func infoForm(mut func(p map[string]string)) url.Values {
	p := map[string]string{
		"MerchantID": "3002607", "MerchantTradeNo": "MC20261201ABCDEF1234", "StoreID": "",
		"RtnCode": "2", "RtnMsg": "Get VirtualAccount Succeeded", "TradeNo": "2612020030051234",
		"TradeAmt": "1280", "PaymentType": "ATM_TAISHIN", "TradeDate": "2026/12/02 00:30:05",
		"BankCode": "812", "vAccount": "9103522850913757", "ExpireDate": "2026/12/05",
		"CustomField1": "",
	}
	if mut != nil {
		mut(p)
	}
	p["CheckMacValue"] = CheckMacValue(p, officialKey, officialIV)
	f := url.Values{}
	for k, v := range p {
		f.Set(k, v)
	}
	return f
}

func cvs(p map[string]string) {
	delete(p, "BankCode")
	delete(p, "vAccount")
	p["PaymentType"], p["RtnCode"], p["RtnMsg"] = "CVS_CVS", "10100073", "Get CVS Code Succeeded."
	p["PaymentNo"], p["ExpireDate"] = "LLL22251222", "2026/12/09 00:30:05"
}

func barcodes(p map[string]string) {
	cvs(p)
	delete(p, "PaymentNo")
	p["PaymentType"] = "BARCODE_BARCODE"
	p["Barcode1"], p["Barcode2"], p["Barcode3"] = "151209608", "9103522850913757", "120936000001280"
}

func TestParsePaymentInfo(t *testing.T) {
	taipei := func(y int, mo time.Month, d, h, mi, s int) time.Time {
		return time.Date(y, mo, d, h, mi, s, 0, time.UTC).Add(-8 * time.Hour)
	}
	tests := []struct {
		name    string
		form    url.Values
		wantErr string // "" = accepted
		want    PaymentInfo
	}{
		{"ATM account", infoForm(nil), "", PaymentInfo{
			Method: OfflineATM, PaymentType: "ATM_TAISHIN", RtnCode: 2, RtnMsg: "Get VirtualAccount Succeeded",
			Issued: true, ExpiresAt: taipei(2026, 12, 5, 23, 59, 59), BankCode: "812", VAccount: "9103522850913757",
		}},
		{"CVS code", infoForm(cvs), "", PaymentInfo{
			Method: OfflineCVS, PaymentType: "CVS_CVS", RtnCode: 10100073, RtnMsg: "Get CVS Code Succeeded.",
			Issued: true, ExpiresAt: taipei(2026, 12, 9, 0, 30, 5), PaymentNo: "LLL22251222",
		}},
		{"barcode", infoForm(barcodes), "", PaymentInfo{
			Method: OfflineBarcode, PaymentType: "BARCODE_BARCODE", RtnCode: 10100073, RtnMsg: "Get CVS Code Succeeded.",
			Issued: true, ExpiresAt: taipei(2026, 12, 9, 0, 30, 5),
			Barcodes: [3]string{"151209608", "9103522850913757", "120936000001280"},
		}},
		{"ATM not issued", infoForm(func(p map[string]string) {
			p["RtnCode"], p["RtnMsg"], p["BankCode"], p["vAccount"], p["ExpireDate"] = "10100058", "Get VirtualAccount Failed", "", "", ""
		}), "", PaymentInfo{Method: OfflineATM, PaymentType: "ATM_TAISHIN", RtnCode: 10100058, RtnMsg: "Get VirtualAccount Failed"}},
		{"ATM code on a CVS trade isn't issued", infoForm(func(p map[string]string) { cvs(p); p["RtnCode"] = "2" }), "", PaymentInfo{
			Method: OfflineCVS, PaymentType: "CVS_CVS", RtnCode: 2, RtnMsg: "Get CVS Code Succeeded.",
		}},
		{"forged", func() url.Values { f := infoForm(nil); f.Set("vAccount", "1111111111"); return f }(), "CheckMacValue", PaymentInfo{}},
		{"another merchant", infoForm(func(p map[string]string) { p["MerchantID"] = "2000132" }), "not ours", PaymentInfo{}},
		{"repeated field", func() url.Values { f := infoForm(nil); f.Add("vAccount", "1"); return f }(), "sent 2 times", PaymentInfo{}},
		{"card payment", infoForm(func(p map[string]string) { p["PaymentType"] = "Credit_CreditCard" }), "PaymentType", PaymentInfo{}},
		{"no trade number", infoForm(func(p map[string]string) { p["TradeNo"] = "" }), "TradeNo", PaymentInfo{}},
		{"bad merchant trade number", infoForm(func(p map[string]string) { p["MerchantTradeNo"] = "MC-1" }), "MerchantTradeNo", PaymentInfo{}},
		{"fractional amount", infoForm(func(p map[string]string) { p["TradeAmt"] = "1.5" }), "TradeAmt", PaymentInfo{}},
		{"no deadline", infoForm(func(p map[string]string) { p["ExpireDate"] = "" }), "ExpireDate", PaymentInfo{}},
		{"bad deadline", infoForm(func(p map[string]string) { p["ExpireDate"] = "12/05/2026" }), "ExpireDate", PaymentInfo{}},
		{"bad bank code", infoForm(func(p map[string]string) { p["BankCode"] = "81" }), "BankCode", PaymentInfo{}},
		{"no ATM account", infoForm(func(p map[string]string) { p["vAccount"] = "" }), "vAccount", PaymentInfo{}},
		{"no CVS code", infoForm(func(p map[string]string) { cvs(p); p["PaymentNo"] = "" }), "PaymentNo", PaymentInfo{}},
		{"CVS code with a space", infoForm(func(p map[string]string) { cvs(p); p["PaymentNo"] = "LLL 1" }), "PaymentNo", PaymentInfo{}},
		{"missing barcode", infoForm(func(p map[string]string) { barcodes(p); delete(p, "Barcode3") }), "Barcode3", PaymentInfo{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in, err := stage.ParsePaymentInfo(tt.form)
			if tt.wantErr != "" {
				if !errors.Is(err, ErrNotification) || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("err = %v, want ErrNotification containing %q", err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			want := tt.want
			want.MerchantTradeNo, want.TradeNo, want.Amount = "MC20261201ABCDEF1234", "2612020030051234", money.TWD(1280)
			want.TradeDate = taipei(2026, 12, 2, 0, 30, 5)
			if !in.ExpiresAt.Equal(want.ExpiresAt) || !in.TradeDate.Equal(want.TradeDate) {
				t.Fatalf("ExpiresAt %v / TradeDate %v, want %v / %v", in.ExpiresAt, in.TradeDate, want.ExpiresAt, want.TradeDate)
			}
			in.ExpiresAt, in.TradeDate = want.ExpiresAt, want.TradeDate
			if in != want {
				t.Fatalf("got  %+v\nwant %+v", in, want)
			}
		})
	}
}
