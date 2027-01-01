package ecpay

import (
	"crypto/rand"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
	"github.com/underthecea/monicacafe/backend/internal/platform/tz"
)

// ECPay's field limits for AioCheckOut/V5 (#602).
const (
	maxTradeNo   = 20
	maxItemName  = 400
	maxTradeDesc = 200
	maxURL       = 200
	dateLayout   = "2006/01/02 15:04:05"
)

// NewTradeNo returns a random MerchantTradeNo: 20 characters from A–Z and
// 2–7 (100 random bits), so two orders never share one and a number can't be
// guessed from another.
func NewTradeNo() string {
	return rand.Text()[:maxTradeNo]
}

var tradeNo = regexp.MustCompile(`^[A-Za-z0-9]{1,20}$`)

// Checkout is one payment request. Items are the order's line names (seller
// text); ECPay shows them joined by '#' on its payment page.
type Checkout struct {
	TradeNo     string
	At          time.Time // when the trade is created; sent in Taiwan time
	Amount      money.TWD
	Items       []string
	Description string // TradeDesc; "Moni Cafe" when empty
	// ReturnURL receives ECPay's server-to-server payment notification;
	// ClientBackURL (optional) is where ECPay's "back to shop" button goes.
	ReturnURL     string
	ClientBackURL string
	// PaymentInfoURL (optional) receives the ATM account / CVS code / barcode
	// ECPay issues when the buyer picks an offline method (#606);
	// OrderResultURL (optional) is where the buyer's browser posts the result.
	PaymentInfoURL string
	OrderResultURL string
}

// ErrCheckout wraps every reason CheckoutForm refuses a request.
var ErrCheckout = errors.New("ecpay: invalid checkout")

func checkoutErr(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrCheckout, fmt.Sprintf(format, a...))
}

// CheckoutForm returns the signed fields the buyer's browser posts to
// m.CheckoutURL(). ChoosePayment is ALL: the buyer picks card, ATM or CVS
// code on ECPay's page.
func (m Merchant) CheckoutForm(c Checkout) (map[string]string, error) {
	if err := m.Check(); err != nil {
		return nil, err
	}
	if !tradeNo.MatchString(c.TradeNo) {
		return nil, checkoutErr("TradeNo must be 1-%d letters or digits", maxTradeNo)
	}
	if c.At.IsZero() {
		return nil, checkoutErr("At is not set")
	}
	if c.Amount < 1 || c.Amount > money.Max {
		return nil, checkoutErr("Amount must be NT$1 to %s, got %s", money.Max, c.Amount)
	}
	items, err := itemName(c.Items)
	if err != nil {
		return nil, err
	}
	desc := strings.TrimSpace(c.Description)
	if desc == "" {
		desc = "Moni Cafe"
	}
	if err := plainText("Description", desc, maxTradeDesc); err != nil {
		return nil, err
	}
	if err := callbackURL("ReturnURL", c.ReturnURL); err != nil {
		return nil, err
	}
	p := map[string]string{
		"MerchantID":        m.ID,
		"MerchantTradeNo":   c.TradeNo,
		"MerchantTradeDate": tz.ToTaipei(c.At).Format(dateLayout),
		"PaymentType":       "aio",
		"TotalAmount":       strconv.FormatInt(int64(c.Amount), 10),
		"TradeDesc":         desc,
		"ItemName":          items,
		"ReturnURL":         c.ReturnURL,
		"ChoosePayment":     "ALL",
		"EncryptType":       "1",
	}
	for _, o := range []struct {
		field, url string
		check      func(field, raw string) error
	}{
		{"ClientBackURL", c.ClientBackURL, httpsURL},
		{"PaymentInfoURL", c.PaymentInfoURL, callbackURL},
		{"OrderResultURL", c.OrderResultURL, httpsURL},
	} {
		if o.url == "" {
			continue
		}
		if err := o.check(o.field, o.url); err != nil {
			return nil, err
		}
		p[o.field] = o.url
	}
	p["CheckMacValue"] = CheckMacValue(p, m.HashKey, m.HashIV)
	return p, nil
}

// itemName joins line names with '#', ECPay's separator. A '#' inside a name
// becomes '＃' so it can't split the line, and an '&' becomes '＆': the trade
// query's reply carries ItemName unencoded, so an '&' there would split the
// field and its CheckMacValue could never match (#1075). A list longer than 400
// characters is cut on a character boundary and ends with '…'. Format (Cf)
// characters are removed: they're invisible, and the catalogue allows some in
// coffee names (the zero-width joiner of emoji sequences, #971).
var itemSeparators = strings.NewReplacer("#", "＃", "&", "＆")

func itemName(items []string) (string, error) {
	if len(items) == 0 {
		return "", checkoutErr("Items is empty")
	}
	names := make([]string, len(items))
	for i, it := range items {
		// Map would turn invalid bytes into U+FFFD and hide them from plainText.
		if utf8.ValidString(it) {
			it = strings.Map(dropFormat, it)
		}
		it = itemSeparators.Replace(strings.TrimSpace(it))
		if it == "" {
			return "", checkoutErr("item %d has no name", i+1)
		}
		if err := plainText("item name", it, -1); err != nil {
			return "", err
		}
		names[i] = it
	}
	s := strings.Join(names, "#")
	if utf8.RuneCountInString(s) <= maxItemName {
		return s, nil
	}
	r := []rune(s)[:maxItemName-1]
	return strings.TrimRight(string(r), "#") + "…", nil
}

// dropFormat is a strings.Map function that removes format (Cf) characters.
func dropFormat(r rune) rune {
	if unicode.Is(unicode.Cf, r) {
		return -1
	}
	return r
}

// plainText refuses invalid UTF-8 and control / format characters (they'd
// break ECPay's page or the signature) and, when max ≥ 0, more than max
// characters.
func plainText(field, s string, max int) error {
	if !utf8.ValidString(s) {
		return checkoutErr("%s is not valid UTF-8", field)
	}
	for _, r := range s {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return checkoutErr("%s contains a control character", field)
		}
	}
	if max >= 0 && utf8.RuneCountInString(s) > max {
		return checkoutErr("%s is longer than %d characters", field, max)
	}
	return nil
}

// httpsURL: ECPay posts and redirects only to absolute https URLs of ≤ 200
// characters, with a host name (not just ":443", #661) and no "#fragment",
// which a server-to-server post can't carry.
func httpsURL(field, raw string) error {
	if len(raw) > maxURL {
		return checkoutErr("%s is longer than %d characters", field, maxURL)
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
		return checkoutErr("%s must be an absolute https:// URL", field)
	}
	if strings.Contains(raw, "#") {
		return checkoutErr("%s must not have a #fragment", field)
	}
	return nil
}

// callbackURL is httpsURL for the server-to-server notifications (ReturnURL,
// PaymentInfoURL): ECPay posts them only to ports 80 / 443, so with https any
// other explicit port would never be reached (#609). Browser redirects
// (ClientBackURL, OrderResultURL) may use any port.
func callbackURL(field, raw string) error {
	if err := httpsURL(field, raw); err != nil {
		return err
	}
	if u, _ := url.Parse(raw); u.Port() != "" && u.Port() != "443" {
		return checkoutErr("%s must use port 443: ECPay doesn't post to port %s", field, u.Port())
	}
	return nil
}
