package ecpay

import (
	"errors"
	"fmt"
	"net/url"
	"strconv"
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
	p := make(map[string]string, len(form))
	for k, vs := range form {
		if len(vs) != 1 {
			return Notification{}, notificationErr("field %s sent %d times", k, len(vs))
		}
		p[k] = vs[0]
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
	amt, err := strconv.ParseInt(p["TradeAmt"], 10, 64)
	if err != nil || amt < 0 || amt > int64(money.Max) {
		return Notification{}, notificationErr("TradeAmt %q is not a whole NT$ amount", p["TradeAmt"])
	}
	n.Amount = money.TWD(amt)
	if d := p["PaymentDate"]; d != "" {
		t, err := time.ParseInLocation(dateLayout, d, tz.Taipei)
		if err != nil {
			return Notification{}, notificationErr("PaymentDate %q is not yyyy/MM/dd HH:mm:ss", d)
		}
		n.PaymentDate = t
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
