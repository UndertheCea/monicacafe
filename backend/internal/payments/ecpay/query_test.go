package ecpay

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
)

const queryNo = "MC20261201ABCDEF1234"

// queryReply is a QueryTradeInfo answer as ECPay sends it, signed for stage.
func queryReply(mut func(p map[string]string)) string {
	p := map[string]string{
		"MerchantID": "3002607", "MerchantTradeNo": queryNo, "StoreID": "", "TradeNo": "2612020030051234",
		"TradeAmt": "1280", "PaymentDate": "2026/12/02 00:31:40", "PaymentType": "Credit_CreditCard",
		"HandlingCharge": "26", "PaymentTypeChargeFee": "26", "TradeDate": "2026/12/02 00:30:05",
		"TradeStatus": "1", "ItemName": "衣索比亞 古吉#肯亞 AA", "CustomField1": "",
	}
	if mut != nil {
		mut(p)
	}
	if _, keep := p["CheckMacValue"]; !keep {
		p["CheckMacValue"] = CheckMacValue(p, officialKey, officialIV)
	}
	f := url.Values{}
	for k, v := range p {
		f.Set(k, v)
	}
	return f.Encode()
}

func TestQueryRequest(t *testing.T) {
	now := time.Unix(1764606600, 0)
	f, err := stage.queryRequest(queryNo, now)
	if err != nil {
		t.Fatal(err)
	}
	p, _ := singleValues(f)
	if p["MerchantID"] != "3002607" || p["MerchantTradeNo"] != queryNo || p["TimeStamp"] != "1764606600" {
		t.Fatalf("fields = %v", p)
	}
	if !Verify(p, officialKey, officialIV) {
		t.Fatal("request is not signed")
	}
	if _, err := stage.queryRequest("has space", now); !errors.Is(err, ErrQuery) {
		t.Fatalf("malformed trade number: err = %v", err)
	}
	if _, err := (Merchant{ID: "x"}).queryRequest(queryNo, now); err == nil {
		t.Fatal("bad merchant accepted")
	}
}

func TestQueryURL(t *testing.T) {
	if got := stage.QueryURL(); got != "https://payment-stage.ecpay.com.tw/Cashier/QueryTradeInfo/V5" {
		t.Fatal(got)
	}
	prod := stage
	prod.Env = Production
	if got := prod.QueryURL(); got != "https://payment.ecpay.com.tw/Cashier/QueryTradeInfo/V5" {
		t.Fatal(got)
	}
}

func TestParseTrade(t *testing.T) {
	tests := []struct {
		name    string
		body    string
		wantErr string // "" = accepted
		status  TradeStatus
	}{
		{"paid", queryReply(nil), "", TradePaid},
		{"unpaid", queryReply(func(p map[string]string) { p["TradeStatus"] = "0"; p["PaymentDate"] = ""; p["TradeNo"] = "" }), "", TradeUnpaid},
		{"failed", queryReply(func(p map[string]string) { p["TradeStatus"] = "10200095"; p["PaymentDate"] = "" }), "", TradeFailed},
		{"failed, unknown trade, amount 0", queryReply(func(p map[string]string) {
			p["TradeStatus"] = "10200047"
			p["TradeAmt"] = "0"
			p["TradeNo"] = ""
			p["TradeDate"] = ""
			p["PaymentDate"] = ""
		}), "", TradeFailed},
		{"failed, no amount", queryReply(func(p map[string]string) { p["TradeStatus"] = "10200047"; p["TradeAmt"] = ""; p["PaymentDate"] = "" }), "", TradeFailed},
		{"failed, bad amount", queryReply(func(p map[string]string) { p["TradeStatus"] = "10200047"; p["TradeAmt"] = "-1"; p["PaymentDate"] = "" }), "TradeAmt", 0},
		{"paid, amount 0", queryReply(func(p map[string]string) { p["TradeAmt"] = "0" }), "TradeAmt", 0},
		{"unpaid, amount 0", queryReply(func(p map[string]string) { p["TradeStatus"] = "0"; p["TradeAmt"] = "0"; p["PaymentDate"] = "" }), "TradeAmt", 0},
		{"forged", queryReply(func(p map[string]string) { p["CheckMacValue"] = strings.Repeat("A", 64) }), "CheckMacValue", 0},
		{"unsigned", queryReply(func(p map[string]string) { p["CheckMacValue"] = "" }), "CheckMacValue", 0},
		{"error text", "CheckMacValue Error", "CheckMacValue", 0},
		{"another merchant", queryReply(func(p map[string]string) { p["MerchantID"] = "2000132" }), "not ours", 0},
		{"another trade", queryReply(func(p map[string]string) { p["MerchantTradeNo"] = "MC0000000000000000XX" }), "not \"" + queryNo, 0},
		{"status text", queryReply(func(p map[string]string) { p["TradeStatus"] = "paid" }), "TradeStatus", 0},
		{"fractional amount", queryReply(func(p map[string]string) { p["TradeAmt"] = "12.5" }), "TradeAmt", 0},
		{"bad date", queryReply(func(p map[string]string) { p["TradeDate"] = "2026-12-02" }), "TradeDate", 0},
		{"paid without date", queryReply(func(p map[string]string) { p["PaymentDate"] = "" }), "PaymentDate", 0},
		{"repeated field", queryReply(nil) + "&TradeStatus=0", "sent 2 times", 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tr, err := stage.parseTrade(tt.body, queryNo)
			if tt.wantErr != "" {
				if !errors.Is(err, ErrQuery) || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("err = %v, want ErrQuery containing %q", err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if tr.Status != tt.status || tr.MerchantTradeNo != queryNo {
				t.Fatalf("got %+v", tr)
			}
		})
	}
}

func TestParseTradeFields(t *testing.T) {
	tr, err := stage.parseTrade(queryReply(nil), queryNo)
	if err != nil {
		t.Fatal(err)
	}
	if tr.TradeNo != "2612020030051234" || tr.Amount != money.TWD(1280) || tr.PaymentType != "Credit_CreditCard" || tr.RawStatus != "1" {
		t.Fatalf("got %+v", tr)
	}
	if want := time.Date(2026, 12, 1, 16, 31, 40, 0, time.UTC); !tr.PaymentDate.Equal(want) {
		t.Fatalf("PaymentDate = %v, want %v", tr.PaymentDate, want)
	}
	if want := time.Date(2026, 12, 1, 16, 30, 5, 0, time.UTC); !tr.TradeDate.Equal(want) {
		t.Fatalf("TradeDate = %v, want %v", tr.TradeDate, want)
	}
}

// toServer sends every request to srv, whatever its URL.
type toServer struct{ srv *httptest.Server }

func (s toServer) RoundTrip(r *http.Request) (*http.Response, error) {
	u, _ := url.Parse(s.srv.URL)
	r = r.Clone(r.Context())
	r.URL.Scheme, r.URL.Host = u.Scheme, u.Host
	return http.DefaultTransport.RoundTrip(r)
}

func TestQueryTrade(t *testing.T) {
	tests := []struct {
		name    string
		status  int
		body    string
		wantErr string
	}{
		{"ok", http.StatusOK, queryReply(nil) + "\r\n", ""},
		{"server error", http.StatusInternalServerError, queryReply(nil), "HTTP 500"},
		{"huge reply", http.StatusOK, queryReply(nil) + "&x=" + strings.Repeat("a", maxQueryReply), "larger"},
		{"forged", http.StatusOK, queryReply(func(p map[string]string) { p["TradeAmt"] = "1" }) + "&TradeAmt=1", "sent 2 times"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/Cashier/QueryTradeInfo/V5" ||
					r.Header.Get("Content-Type") != "application/x-www-form-urlencoded" {
					http.Error(w, "bad request", http.StatusBadRequest)
					return
				}
				if err := r.ParseForm(); err != nil {
					http.Error(w, err.Error(), http.StatusBadRequest)
					return
				}
				p, err := singleValues(r.PostForm)
				ts, _ := strconv.ParseInt(p["TimeStamp"], 10, 64)
				if err != nil || !Verify(p, officialKey, officialIV) || p["MerchantTradeNo"] != queryNo ||
					time.Since(time.Unix(ts, 0)).Abs() > time.Minute {
					http.Error(w, "CheckMacValue Error", http.StatusBadRequest)
					return
				}
				w.WriteHeader(tt.status)
				_, _ = w.Write([]byte(tt.body))
			}))
			defer srv.Close()
			tr, err := stage.QueryTrade(context.Background(), &http.Client{Transport: toServer{srv}}, queryNo)
			if tt.wantErr != "" {
				if !errors.Is(err, ErrQuery) || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("err = %v, want ErrQuery containing %q", err, tt.wantErr)
				}
				return
			}
			if err != nil || tr.Status != TradePaid {
				t.Fatalf("trade = %+v, err = %v", tr, err)
			}
		})
	}
}

func TestQueryTradeTransportError(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := stage.QueryTrade(ctx, &http.Client{Transport: toServer{srv}}, queryNo); !errors.Is(err, ErrQuery) {
		t.Fatalf("err = %v, want ErrQuery", err)
	}
}

// A 3xx is a failed query, never followed (#807), whatever the caller's client
// would do on its own; the caller's client is left as it was.
func TestQueryTradeRefusesRedirects(t *testing.T) {
	for _, code := range []int{http.StatusFound, http.StatusTemporaryRedirect, http.StatusPermanentRedirect} {
		t.Run(strconv.Itoa(code), func(t *testing.T) {
			hits := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hits++
				if r.URL.Path == "/elsewhere" {
					_, _ = w.Write([]byte(queryReply(nil)))
					return
				}
				http.Redirect(w, r, "/elsewhere", code)
			}))
			defer srv.Close()
			hc := &http.Client{Transport: toServer{srv}}
			_, err := stage.QueryTrade(context.Background(), hc, queryNo)
			if !errors.Is(err, ErrQuery) || !strings.Contains(err.Error(), "HTTP "+strconv.Itoa(code)) {
				t.Fatalf("err = %v, want ErrQuery with HTTP %d", err, code)
			}
			if hits != 1 {
				t.Fatalf("server hit %d times, want 1 (redirect not followed)", hits)
			}
			if hc.CheckRedirect != nil {
				t.Fatal("the caller's client was changed")
			}
		})
	}
}

// rawQueryReply signs p and joins it as raw k=v pairs, nothing URL-encoded, the
// way ECPay is reported to answer QueryTradeInfo (#885).
func rawQueryReply(mut func(p map[string]string)) string {
	f, _ := url.ParseQuery(queryReply(mut))
	parts := make([]string, 0, len(f))
	for k, vs := range f {
		parts = append(parts, k+"="+vs[0])
	}
	return strings.Join(parts, "&")
}

func TestParseTradeRawValues(t *testing.T) {
	for _, name := range []string{"A+B", "100% Arabica", "A; B", "Blend %41", "衣索比亞 古吉#肯亞 AA", "x=y", "Milk ＆ Honey"} {
		set := func(p map[string]string) { p["ItemName"] = name }
		for kind, body := range map[string]string{"raw": rawQueryReply(set), "encoded": queryReply(set)} {
			if _, err := stage.parseTrade(body, queryNo); err != nil {
				t.Errorf("%s ItemName %q: %v", kind, name, err)
			}
		}
	}
	// Raw or decoded, the fields still need their CheckMacValue.
	forged := strings.Replace(rawQueryReply(func(p map[string]string) { p["ItemName"] = "A+B" }), "TradeAmt=1280", "TradeAmt=1", 1)
	if _, err := stage.parseTrade(forged, queryNo); !errors.Is(err, ErrQuery) || !strings.Contains(err.Error(), "CheckMacValue") {
		t.Fatalf("forged amount: err = %v", err)
	}
	dup := rawQueryReply(nil) + "&TradeStatus=1"
	if _, err := stage.parseTrade(dup, queryNo); !errors.Is(err, ErrQuery) {
		t.Fatalf("repeated field: err = %v", err)
	}
}

func TestRawPairs(t *testing.T) {
	tests := []struct {
		body    string
		want    map[string]string
		wantErr bool
	}{
		{"a=1&b=x+y%41", map[string]string{"a": "1", "b": "x+y%41"}, false},
		{"a=b=c&&d=", map[string]string{"a": "b=c", "d": ""}, false},
		{"", map[string]string{}, false},
		{"a=1&a=2", nil, true},
		{"a=1&novalue", nil, true},
		{"=1", nil, true},
	}
	for _, tt := range tests {
		got, err := rawPairs(tt.body)
		if (err != nil) != tt.wantErr {
			t.Errorf("rawPairs(%q) err = %v", tt.body, err)
			continue
		}
		if !tt.wantErr && len(got) != len(tt.want) {
			t.Errorf("rawPairs(%q) = %v, want %v", tt.body, got, tt.want)
		}
		for k, v := range tt.want {
			if got[k] != v {
				t.Errorf("rawPairs(%q)[%s] = %q, want %q", tt.body, k, got[k], v)
			}
		}
	}
}
