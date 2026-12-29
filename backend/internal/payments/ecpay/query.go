package ecpay

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
)

// QueryURL is the QueryTradeInfo/V5 endpoint the server posts to (#605).
func (m Merchant) QueryURL() string {
	if m.Env == Production {
		return "https://payment.ecpay.com.tw/Cashier/QueryTradeInfo/V5"
	}
	return "https://payment-stage.ecpay.com.tw/Cashier/QueryTradeInfo/V5"
}

// TradeStatus is ECPay's TradeStatus: 0 = not paid yet, 1 = paid, anything
// else (e.g. 10200095) = the payment failed.
type TradeStatus int

const (
	TradeUnpaid TradeStatus = iota
	TradePaid
	TradeFailed
)

// Trade is ECPay's verified answer to a QueryTradeInfo request. Reconciling
// a trade whose ReturnURL notification never arrived starts here.
type Trade struct {
	MerchantTradeNo string
	TradeNo         string // ECPay's; empty until the buyer reached ECPay's page
	Status          TradeStatus
	RawStatus       string    // TradeStatus as sent, for logs
	Amount          money.TWD // 0 only for a failed trade that ECPay reports without one (#1042)
	PaymentType     string
	TradeDate       time.Time
	PaymentDate     time.Time // zero while unpaid
}

// ErrQuery wraps every reason QueryTrade can't give a verified answer: a bad
// request, a transport error, a non-200 reply or an unsigned / forged body.
var ErrQuery = errors.New("ecpay: trade query failed")

func queryErr(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrQuery, fmt.Sprintf(format, a...))
}

const (
	queryTimeout  = 15 * time.Second
	maxQueryReply = 64 << 10
)

// queryRequest is the signed form for one trade; TimeStamp is Unix seconds
// (ECPay accepts it for 3 minutes).
func (m Merchant) queryRequest(merchantTradeNo string, now time.Time) (url.Values, error) {
	if err := m.Check(); err != nil {
		return nil, err
	}
	if !tradeNo.MatchString(merchantTradeNo) {
		return nil, queryErr("MerchantTradeNo %q is malformed", merchantTradeNo)
	}
	p := map[string]string{
		"MerchantID":      m.ID,
		"MerchantTradeNo": merchantTradeNo,
		"TimeStamp":       strconv.FormatInt(now.Unix(), 10),
	}
	p["CheckMacValue"] = CheckMacValue(p, m.HashKey, m.HashIV)
	f := url.Values{}
	for k, v := range p {
		f.Set(k, v)
	}
	return f, nil
}

// QueryTrade asks ECPay for the status of merchantTradeNo and returns it only
// when ECPay's CheckMacValue matches and the answer is about that trade of
// ours. hc nil = a client with a 15 s timeout. Redirects are never followed
// (#807): the signed form goes to ECPay's query URL and nowhere else, and a
// 3xx is a failed query like any other non-200.
func (m Merchant) QueryTrade(ctx context.Context, hc *http.Client, merchantTradeNo string) (Trade, error) {
	form, err := m.queryRequest(merchantTradeNo, time.Now())
	if err != nil {
		return Trade{}, err
	}
	c := http.Client{Timeout: queryTimeout}
	if hc != nil {
		c = *hc // a copy, so the caller's client keeps its own redirect policy
	}
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.QueryURL(), strings.NewReader(form.Encode()))
	if err != nil {
		return Trade{}, queryErr("%v", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := c.Do(req)
	if err != nil {
		return Trade{}, queryErr("%v", err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, maxQueryReply+1))
	if err != nil {
		return Trade{}, queryErr("reading the reply: %v", err)
	}
	if res.StatusCode != http.StatusOK {
		return Trade{}, queryErr("HTTP %d", res.StatusCode)
	}
	if len(body) > maxQueryReply {
		return Trade{}, queryErr("reply is larger than %d bytes", maxQueryReply)
	}
	return m.parseTrade(string(body), merchantTradeNo)
}

// parseTrade verifies and reads a QueryTradeInfo reply: k=v pairs joined by &.
func (m Merchant) parseTrade(body, merchantTradeNo string) (Trade, error) {
	p, err := m.verifiedReply(strings.TrimSpace(body))
	if err != nil {
		return Trade{}, err
	}
	if p["MerchantID"] != m.ID {
		return Trade{}, queryErr("MerchantID %q is not ours", p["MerchantID"])
	}
	if p["MerchantTradeNo"] != merchantTradeNo {
		return Trade{}, queryErr("reply is about trade %q, not %q", p["MerchantTradeNo"], merchantTradeNo)
	}
	t := Trade{
		MerchantTradeNo: merchantTradeNo,
		TradeNo:         p["TradeNo"],
		RawStatus:       p["TradeStatus"],
		PaymentType:     p["PaymentType"],
	}
	switch code, err := strconv.Atoi(t.RawStatus); {
	case err != nil:
		return Trade{}, queryErr("TradeStatus %q is not a number", t.RawStatus)
	case code == 0:
		t.Status = TradeUnpaid
	case code == 1:
		t.Status = TradePaid
	default:
		t.Status = TradeFailed
	}
	// A trade ECPay never saw (the buyer didn't reach its page) can come back
	// failed with TradeAmt 0 or none; that is still an answer, so the order's
	// stock hold can be released (#1042). Paid and unpaid trades keep NT$1+.
	if raw := p["TradeAmt"]; t.Status == TradeFailed && (raw == "" || strings.Trim(raw, "0") == "") {
		t.Amount = 0
	} else if t.Amount, err = parseAmount(raw); err != nil {
		return Trade{}, queryErr("%v", err)
	}
	if t.TradeDate, err = parseDate("TradeDate", p["TradeDate"]); err != nil {
		return Trade{}, queryErr("%v", err)
	}
	if t.PaymentDate, err = parseDate("PaymentDate", p["PaymentDate"]); err != nil {
		return Trade{}, queryErr("%v", err)
	}
	if t.Status == TradePaid && t.PaymentDate.IsZero() {
		return Trade{}, queryErr("paid trade has no PaymentDate")
	}
	return t, nil
}

// verifiedReply reads the reply's fields and checks their CheckMacValue. ECPay is
// reported to send the values as they are, not URL-encoded (#885): decoding
// "ItemName=A+B" would give "A B" and fail the MAC, and "100% Arabica" would not
// parse at all. So the raw values are tried first and the form-decoded ones
// second; either way the fields must carry a valid CheckMacValue.
func (m Merchant) verifiedReply(body string) (map[string]string, error) {
	var lastErr error
	for _, read := range []func(string) (map[string]string, error){rawPairs, decodedPairs} {
		p, err := read(body)
		if err != nil {
			lastErr = queryErr("%v", err)
			continue
		}
		if p["CheckMacValue"] != "" && Verify(p, m.HashKey, m.HashIV) {
			return p, nil
		}
		lastErr = queryErr("CheckMacValue does not match")
	}
	return nil, lastErr
}

// rawPairs splits a reply on & and each pair at its first =, decoding nothing.
func rawPairs(body string) (map[string]string, error) {
	p := map[string]string{}
	for pair := range strings.SplitSeq(body, "&") {
		if pair == "" {
			continue
		}
		k, v, ok := strings.Cut(pair, "=")
		if !ok || k == "" {
			return nil, errors.New("reply is not k=v pairs")
		}
		if _, dup := p[k]; dup {
			return nil, fmt.Errorf("field %s sent more than once", k)
		}
		p[k] = v
	}
	return p, nil
}

// decodedPairs reads a form-encoded reply.
func decodedPairs(body string) (map[string]string, error) {
	form, err := url.ParseQuery(body)
	if err != nil {
		return nil, errors.New("reply is not form-encoded")
	}
	return singleValues(form)
}
