package ecpay

import (
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

var stage = Merchant{ID: "3002607", HashKey: officialKey, HashIV: officialIV, Env: Stage}

func goodCheckout() Checkout {
	return Checkout{
		TradeNo:   "MC20261201ABCDEF1234",
		At:        time.Date(2026, 12, 1, 16, 30, 5, 0, time.UTC), // 00:30:05 on the 2nd in Taipei
		Amount:    1280,
		Items:     []string{"衣索比亞 古吉 x2", "Kenya AA x1"},
		ReturnURL: "https://monicafe.tw/api/ecpay/notify",
	}
}

func TestCheckoutForm(t *testing.T) {
	p, err := stage.CheckoutForm(goodCheckout())
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"MerchantID": "3002607", "MerchantTradeNo": "MC20261201ABCDEF1234",
		"MerchantTradeDate": "2026/12/02 00:30:05", "PaymentType": "aio", "TotalAmount": "1280",
		"TradeDesc": "Moni Cafe", "ItemName": "衣索比亞 古吉 x2#Kenya AA x1",
		"ReturnURL": "https://monicafe.tw/api/ecpay/notify", "ChoosePayment": "ALL", "EncryptType": "1",
	}
	for k, v := range want {
		if p[k] != v {
			t.Errorf("%s = %q, want %q", k, p[k], v)
		}
	}
	if _, ok := p["ClientBackURL"]; ok {
		t.Error("ClientBackURL sent although unset")
	}
	if len(p) != len(want)+1 {
		t.Errorf("got %d fields, want %d + CheckMacValue", len(p), len(want))
	}
	if !Verify(p, officialKey, officialIV) {
		t.Error("the form's CheckMacValue doesn't verify")
	}
}

func TestCheckoutFormFields(t *testing.T) {
	long := strings.Repeat("咖", 300)
	tests := []struct {
		name    string
		mut     func(*Checkout)
		field   string // checked when wantErr is ""
		want    string
		wantErr string
	}{
		{"description kept", func(c *Checkout) { c.Description = " 精品咖啡 " }, "TradeDesc", "精品咖啡", ""},
		{"client back URL", func(c *Checkout) { c.ClientBackURL = "https://monicafe.tw/orders" }, "ClientBackURL", "https://monicafe.tw/orders", ""},
		{"# in a name can't split the line", func(c *Checkout) { c.Items = []string{"Blend #3", "B"} }, "ItemName", "Blend ＃3#B", ""},
		{"& in a name can't split the query reply", func(c *Checkout) { c.Items = []string{"Milk & Honey", "R&D&"} }, "ItemName", "Milk ＆ Honey#R＆D＆", ""},
		{"long list cut with an ellipsis", func(c *Checkout) { c.Items = []string{long, long} }, "ItemName", strings.Repeat("咖", 300) + "#" + strings.Repeat("咖", 98) + "…", ""},
		{"cut never ends on a separator", func(c *Checkout) { c.Items = []string{strings.Repeat("a", 399), "b"} }, "ItemName", strings.Repeat("a", 399) + "…", ""},
		{"amount NT$1", func(c *Checkout) { c.Amount = 1 }, "TotalAmount", "1", ""},
		{"amount zero", func(c *Checkout) { c.Amount = 0 }, "", "", "Amount"},
		{"amount negative", func(c *Checkout) { c.Amount = -5 }, "", "", "Amount"},
		{"amount over the cap", func(c *Checkout) { c.Amount = 10_000_001 }, "", "", "Amount"},
		{"trade number too long", func(c *Checkout) { c.TradeNo = "MC20261201ABCDEF12345" }, "", "", "TradeNo"},
		{"trade number with a dash", func(c *Checkout) { c.TradeNo = "MC-1" }, "", "", "TradeNo"},
		{"no time", func(c *Checkout) { c.At = time.Time{} }, "", "", "At"},
		{"no items", func(c *Checkout) { c.Items = nil }, "", "", "Items"},
		{"blank item", func(c *Checkout) { c.Items = []string{"A", "  "} }, "", "", "item 2"},
		{"control character in a name", func(c *Checkout) { c.Items = []string{"A\nB"} }, "", "", "control"},
		{"format character removed from a name", func(c *Checkout) { c.Items = []string{"A\u202eB"} }, "ItemName", "AB", ""},
		{"emoji joiner removed from a name", func(c *Checkout) { c.Items = []string{"👩\u200d🌾 Farm Lot"} }, "ItemName", "👩🌾 Farm Lot", ""},
		{"name of only format characters", func(c *Checkout) { c.Items = []string{"\u200b\u200d"} }, "", "", "item 1"},
		{"bell character in a name", func(c *Checkout) { c.Items = []string{"A\x07B"} }, "", "", "control"},
		{"invalid UTF-8", func(c *Checkout) { c.Items = []string{"A\xffB"} }, "", "", "UTF-8"},
		{"description too long", func(c *Checkout) { c.Description = strings.Repeat("x", 201) }, "", "", "Description"},
		{"http return URL", func(c *Checkout) { c.ReturnURL = "http://monicafe.tw/notify" }, "", "", "ReturnURL"},
		{"relative return URL", func(c *Checkout) { c.ReturnURL = "/api/ecpay/notify" }, "", "", "ReturnURL"},
		{"return URL with credentials", func(c *Checkout) { c.ReturnURL = "https://a:b@monicafe.tw/n" }, "", "", "ReturnURL"},
		{"return URL too long", func(c *Checkout) { c.ReturnURL = "https://monicafe.tw/" + strings.Repeat("a", 190) }, "", "", "ReturnURL"},
		{"http client back URL", func(c *Checkout) { c.ClientBackURL = "http://monicafe.tw/" }, "", "", "ClientBackURL"},
		{"return URL with no host name", func(c *Checkout) { c.ReturnURL = "https://:443/n" }, "", "", "ReturnURL"},
		{"payment info URL with no host name", func(c *Checkout) { c.PaymentInfoURL = "https://:443/i" }, "", "", "PaymentInfoURL"},
		{"return URL with a fragment", func(c *Checkout) { c.ReturnURL = "https://monicafe.tw/n#x" }, "", "", "ReturnURL"},
		{"return URL with an empty fragment", func(c *Checkout) { c.ReturnURL = "https://monicafe.tw/n#" }, "", "", "ReturnURL"},
		{"client back URL with a fragment", func(c *Checkout) { c.ClientBackURL = "https://monicafe.tw/orders#top" }, "", "", "ClientBackURL"},
		{"payment info URL", func(c *Checkout) { c.PaymentInfoURL = "https://monicafe.tw/ecpay/info" }, "PaymentInfoURL", "https://monicafe.tw/ecpay/info", ""},
		{"no payment info URL", func(c *Checkout) {}, "PaymentInfoURL", "", ""},
		{"order result URL", func(c *Checkout) { c.OrderResultURL = "https://monicafe.tw/orders/result" }, "OrderResultURL", "https://monicafe.tw/orders/result", ""},
		{"http payment info URL", func(c *Checkout) { c.PaymentInfoURL = "http://monicafe.tw/i" }, "", "", "PaymentInfoURL"},
		{"relative order result URL", func(c *Checkout) { c.OrderResultURL = "/orders" }, "", "", "OrderResultURL"},
		{"return URL on port 8443", func(c *Checkout) { c.ReturnURL = "https://monicafe.tw:8443/n" }, "", "", "ReturnURL"},
		{"return URL on port 443", func(c *Checkout) { c.ReturnURL = "https://monicafe.tw:443/n" }, "ReturnURL", "https://monicafe.tw:443/n", ""},
		{"payment info URL on port 8080", func(c *Checkout) { c.PaymentInfoURL = "https://monicafe.tw:8080/i" }, "", "", "PaymentInfoURL"},
		{"payment info URL on port 443", func(c *Checkout) { c.PaymentInfoURL = "https://monicafe.tw:443/i" }, "PaymentInfoURL", "https://monicafe.tw:443/i", ""},
		{"client back URL on another port", func(c *Checkout) { c.ClientBackURL = "https://monicafe.tw:8443/orders" }, "ClientBackURL", "https://monicafe.tw:8443/orders", ""},
		{"order result URL on another port", func(c *Checkout) { c.OrderResultURL = "https://monicafe.tw:8443/r" }, "OrderResultURL", "https://monicafe.tw:8443/r", ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			c := goodCheckout()
			tc.mut(&c)
			p, err := stage.CheckoutForm(c)
			if tc.wantErr != "" {
				if !errors.Is(err, ErrCheckout) || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("err = %v, want ErrCheckout mentioning %q", err, tc.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if p[tc.field] != tc.want {
				t.Fatalf("%s = %q, want %q", tc.field, p[tc.field], tc.want)
			}
			if n := utf8.RuneCountInString(p["ItemName"]); n > maxItemName {
				t.Fatalf("ItemName has %d characters", n)
			}
			if !Verify(p, officialKey, officialIV) {
				t.Fatal("CheckMacValue doesn't verify")
			}
		})
	}
}

func TestCheckoutFormRefusesABadMerchant(t *testing.T) {
	if _, err := (Merchant{ID: "3002607", HashKey: "short", HashIV: officialIV, Env: Stage}).CheckoutForm(goodCheckout()); err == nil {
		t.Fatal("signed with a malformed HashKey")
	}
}

func TestCheckoutURL(t *testing.T) {
	for _, tc := range []struct {
		env  Env
		want string
	}{
		{Stage, "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5"},
		{Production, "https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5"},
	} {
		if got := (Merchant{Env: tc.env}).CheckoutURL(); got != tc.want {
			t.Errorf("%s: %s, want %s", tc.env, got, tc.want)
		}
	}
}

func TestNewTradeNo(t *testing.T) {
	ok := regexp.MustCompile(`^[A-Z2-7]{20}$`)
	seen := map[string]bool{}
	for range 1000 {
		n := NewTradeNo()
		if !ok.MatchString(n) || !tradeNo.MatchString(n) {
			t.Fatalf("NewTradeNo() = %q", n)
		}
		if seen[n] {
			t.Fatalf("NewTradeNo repeated %q", n)
		}
		seen[n] = true
	}
}
