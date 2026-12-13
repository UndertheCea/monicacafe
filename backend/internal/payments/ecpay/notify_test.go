package ecpay

import (
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
)

// notifyForm is a ReturnURL POST as ECPay sends it, signed for stage.
func notifyForm(mut func(p map[string]string)) url.Values {
	p := map[string]string{
		"MerchantID": "3002607", "MerchantTradeNo": "MC20261201ABCDEF1234", "StoreID": "",
		"RtnCode": "1", "RtnMsg": "交易成功", "TradeNo": "2612020030051234", "TradeAmt": "1280",
		"PaymentDate": "2026/12/02 00:31:40", "PaymentType": "Credit_CreditCard",
		"PaymentTypeChargeFee": "26", "TradeDate": "2026/12/02 00:30:05", "SimulatePaid": "0",
		"CustomField1": "", "CustomField2": "", "CustomField3": "", "CustomField4": "",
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

func TestParseNotification(t *testing.T) {
	n, err := stage.ParseNotification(notifyForm(nil))
	if err != nil {
		t.Fatal(err)
	}
	want := Notification{
		MerchantTradeNo: "MC20261201ABCDEF1234", TradeNo: "2612020030051234", RtnCode: 1, RtnMsg: "交易成功",
		Amount: money.TWD(1280), PaymentType: "Credit_CreditCard",
		PaymentDate: time.Date(2026, 12, 1, 16, 31, 40, 0, time.UTC), Paid: true,
	}
	if !n.PaymentDate.Equal(want.PaymentDate) {
		t.Fatalf("PaymentDate = %v, want %v (Taipei time read as UTC+8)", n.PaymentDate, want.PaymentDate)
	}
	n.PaymentDate = want.PaymentDate
	if n != want {
		t.Fatalf("got %+v\nwant %+v", n, want)
	}
}

func TestParseNotificationCases(t *testing.T) {
	tests := []struct {
		name        string
		form        func() url.Values
		wantErr     string // "" = accepted
		paid, simul bool
		zeroPayDate bool
		wantRtnCode int
	}{
		{"simulated payment is never paid", func() url.Values {
			return notifyForm(func(p map[string]string) { p["SimulatePaid"] = "1" })
		}, "", false, true, false, 1},
		{"failed payment", func() url.Values {
			return notifyForm(func(p map[string]string) { p["RtnCode"] = "10100058"; p["PaymentDate"] = "" })
		}, "", false, false, true, 10100058},
		{"no SimulatePaid field", func() url.Values {
			return notifyForm(func(p map[string]string) { delete(p, "SimulatePaid") })
		}, "", true, false, false, 1},
		{"lowercase CheckMacValue", func() url.Values {
			f := notifyForm(nil)
			f.Set("CheckMacValue", strings.ToLower(f.Get("CheckMacValue")))
			return f
		}, "", true, false, false, 1},
		{"no CheckMacValue", func() url.Values {
			f := notifyForm(nil)
			f.Del("CheckMacValue")
			return f
		}, "CheckMacValue", false, false, false, 0},
		{"amount changed after signing", func() url.Values {
			f := notifyForm(nil)
			f.Set("TradeAmt", "1")
			return f
		}, "CheckMacValue", false, false, false, 0},
		{"signed with another key", func() url.Values {
			f := notifyForm(nil)
			p := map[string]string{}
			for k := range f {
				p[k] = f.Get(k)
			}
			f.Set("CheckMacValue", CheckMacValue(p, "AAAAAAAAAAAAAAAA", officialIV))
			return f
		}, "CheckMacValue", false, false, false, 0},
		{"another merchant", func() url.Values {
			return notifyForm(func(p map[string]string) { p["MerchantID"] = "2000132" })
		}, "MerchantID", false, false, false, 0},
		{"repeated field", func() url.Values {
			f := notifyForm(nil)
			f.Add("RtnCode", "1")
			return f
		}, "sent 2 times", false, false, false, 0},
		{"malformed trade number", func() url.Values {
			return notifyForm(func(p map[string]string) { p["MerchantTradeNo"] = "MC-1" })
		}, "MerchantTradeNo", false, false, false, 0},
		{"no ECPay trade number", func() url.Values {
			return notifyForm(func(p map[string]string) { p["TradeNo"] = "" })
		}, "TradeNo", false, false, false, 0},
		{"RtnCode not a number", func() url.Values {
			return notifyForm(func(p map[string]string) { p["RtnCode"] = "OK" })
		}, "RtnCode", false, false, false, 0},
		{"fractional amount", func() url.Values {
			return notifyForm(func(p map[string]string) { p["TradeAmt"] = "12.5" })
		}, "TradeAmt", false, false, false, 0},
		{"negative amount", func() url.Values {
			return notifyForm(func(p map[string]string) { p["TradeAmt"] = "-1" })
		}, "TradeAmt", false, false, false, 0},
		{"zero amount", func() url.Values {
			return notifyForm(func(p map[string]string) { p["TradeAmt"] = "0" })
		}, "TradeAmt", false, false, false, 0},
		{"signed amount", func() url.Values {
			return notifyForm(func(p map[string]string) { p["TradeAmt"] = "+1280" })
		}, "TradeAmt", false, false, false, 0},
		{"no amount", func() url.Values {
			return notifyForm(func(p map[string]string) { p["TradeAmt"] = "" })
		}, "TradeAmt", false, false, false, 0},
		{"bad payment date", func() url.Values {
			return notifyForm(func(p map[string]string) { p["PaymentDate"] = "2026-12-02T00:31:40" })
		}, "PaymentDate", false, false, false, 0},
		{"paid with no payment date", func() url.Values {
			return notifyForm(func(p map[string]string) { p["PaymentDate"] = "" })
		}, "PaymentDate", false, false, false, 0},
		{"simulated paid with no payment date", func() url.Values {
			return notifyForm(func(p map[string]string) { p["SimulatePaid"] = "1"; p["PaymentDate"] = "" })
		}, "PaymentDate", false, false, false, 0},
		{"bad SimulatePaid", func() url.Values {
			return notifyForm(func(p map[string]string) { p["SimulatePaid"] = "yes" })
		}, "SimulatePaid", false, false, false, 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			n, err := stage.ParseNotification(tc.form())
			if tc.wantErr != "" {
				if !errors.Is(err, ErrNotification) || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("err = %v, want ErrNotification mentioning %q", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if n.Paid != tc.paid || n.Simulated != tc.simul || n.RtnCode != tc.wantRtnCode || n.PaymentDate.IsZero() != tc.zeroPayDate {
				t.Fatalf("got Paid=%v Simulated=%v RtnCode=%d PaymentDate=%v", n.Paid, n.Simulated, n.RtnCode, n.PaymentDate)
			}
		})
	}
}

func TestAckOK(t *testing.T) {
	if AckOK != "1|OK" {
		t.Fatal(AckOK)
	}
}

func TestParseAmount(t *testing.T) {
	tests := []struct {
		raw    string
		want   int64
		wantOK bool
	}{
		{"1", 1, true}, {"1280", 1280, true}, {"0001280", 1280, true}, {"10000000", 10000000, true},
		{"0", 0, false}, {"", 0, false}, {"+1280", 0, false}, {"-1", 0, false}, {" 1280", 0, false},
		{"12.5", 0, false}, {"１２８０", 0, false}, {"10000001", 0, false}, {"99999999999999999999", 0, false},
	}
	for _, tt := range tests {
		t.Run(tt.raw, func(t *testing.T) {
			got, err := parseAmount(tt.raw)
			if (err == nil) != tt.wantOK || int64(got) != tt.want {
				t.Fatalf("parseAmount(%q) = %d, %v; want %d, ok %v", tt.raw, got, err, tt.want, tt.wantOK)
			}
		})
	}
}
