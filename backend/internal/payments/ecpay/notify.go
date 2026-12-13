package ecpay

import (
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
	"github.com/underthecea/monicacafe/backend/internal/platform/tz"
)

// AckOK is the body ECPay expects back from the ReturnURL once a notification
// is recorded; anything else makes ECPay retry it.
const AckOK = "1|OK"

// ErrNotification wraps every reason ParseNotification refuses a callback.
// The handler answers those with an error status and records nothing.
var ErrNotification = errors.New("ecpay: invalid notification")

// Notification is a verified payment result from ECPay's ReturnURL POST (#603).
type Notification struct {
	MerchantTradeNo string // ours (NewTradeNo)
	TradeNo         string // ECPay's; payment_events are idempotent on it
	RtnCode         int
	RtnMsg          string
	Amount          money.TWD // TradeAmt
	PaymentType     string    // e.g. Credit_CreditCard, ATM_LAND, CVS_CVS
	PaymentDate     time.Time // zero when ECPay sent none
	// Paid is RtnCode 1 on a real payment. A payment simulated from ECPay's
	// merchant console (SimulatePaid=1) is never Paid: no money moved.
	Paid      bool
	Simulated bool
}

func notificationErr(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrNotification, fmt.Sprintf(format, a...))
}

// ParseNotification checks a ReturnURL form against m and reads it. It refuses
// a missing or wrong CheckMacValue, another merchant's ID, a repeated field
// (which value was signed would be ambiguous) and malformed numbers or dates.
func (m Merchant) ParseNotification(form url.Values) (Notification, error) {
	p, err := singleValues(form)
	if err != nil {
		return Notification{}, notificationErr("%v", err)
	}
	if p["CheckMacValue"] == "" || !Verify(p, m.HashKey, m.HashIV) {
		return Notification{}, notificationErr("CheckMacValue does not match")
	}
	if p["MerchantID"] != m.ID {
		return Notification{}, notificationErr("MerchantID %q is not ours", p["MerchantID"])
	}
	n := Notification{
		MerchantTradeNo: p["MerchantTradeNo"],
		TradeNo:         p["TradeNo"],
		RtnMsg:          p["RtnMsg"],
		PaymentType:     p["PaymentType"],
	}
	if !tradeNo.MatchString(n.MerchantTradeNo) {
		return Notification{}, notificationErr("MerchantTradeNo %q is malformed", n.MerchantTradeNo)
	}
	if n.TradeNo == "" {
		return Notification{}, notificationErr("TradeNo is missing")
	}
	code, err := strconv.Atoi(p["RtnCode"])
	if err != nil {
		return Notification{}, notificationErr("RtnCode %q is not a number", p["RtnCode"])
	}
	n.RtnCode = code
	amt, err := parseAmount(p["TradeAmt"])
	if err != nil {
		return Notification{}, notificationErr("%v", err)
	}
	n.Amount = amt
	if n.PaymentDate, err = parseDate("PaymentDate", p["PaymentDate"]); err != nil {
		return Notification{}, notificationErr("%v", err)
	}
	// A successful payment always carries its time; refusing one without it (as
	// parseTrade does for QueryTrade) keeps a paid order from a zero paid-at (#654).
	if n.RtnCode == 1 && n.PaymentDate.IsZero() {
		return Notification{}, notificationErr("RtnCode 1 with no PaymentDate")
	}
	switch p["SimulatePaid"] {
	case "", "0":
	case "1":
		n.Simulated = true
	default:
		return Notification{}, notificationErr("SimulatePaid %q is not 0 or 1", p["SimulatePaid"])
	}
	n.Paid = n.RtnCode == 1 && !n.Simulated
	return n, nil
}

// singleValues flattens a form, refusing a field sent more than once: which
// value was signed would be ambiguous.
func singleValues(form url.Values) (map[string]string, error) {
	p := make(map[string]string, len(form))
	for k, vs := range form {
		if len(vs) != 1 {
			return nil, fmt.Errorf("field %s sent %d times", k, len(vs))
		}
		p[k] = vs[0]
	}
	return p, nil
}

// parseAmount reads a whole NT$ amount (TradeAmt): plain digits, at least
// NT$1 like every trade CheckoutForm creates (#808), so "+5", "0" or "" never
// reach a caller comparing it with an order total.
func parseAmount(raw string) (money.TWD, error) {
	if raw == "" || strings.Trim(raw, "0123456789") != "" {
		return 0, fmt.Errorf("TradeAmt %q is not a whole NT$ amount", raw)
	}
	amt, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || amt < 1 || amt > int64(money.Max) {
		return 0, fmt.Errorf("TradeAmt %q is not a whole NT$ amount", raw)
	}
	return money.TWD(amt), nil
}

// parseDate reads ECPay's yyyy/MM/dd HH:mm:ss in Taipei time; "" is the zero time.
func parseDate(field, raw string) (time.Time, error) {
	if raw == "" {
		return time.Time{}, nil
	}
	t, err := time.ParseInLocation(dateLayout, raw, tz.Taipei)
	if err != nil {
		return time.Time{}, fmt.Errorf("%s %q is not yyyy/MM/dd HH:mm:ss", field, raw)
	}
	return t, nil
}
