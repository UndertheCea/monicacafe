package ecpay

import (
	"fmt"
	"regexp"
	"strings"
)

// Env picks ECPay's stage (test) or production servers.
type Env string

const (
	Stage      Env = "stage"
	Production Env = "production"
)

// ParseEnv reads ECPAY_ENV ("stage" or "production", case-insensitive).
func ParseEnv(raw string) (Env, error) {
	switch e := Env(strings.ToLower(strings.TrimSpace(raw))); e {
	case Stage, Production:
		return e, nil
	}
	return "", fmt.Errorf("ECPAY_ENV must be %s or %s, got %q", Stage, Production, raw)
}

// Merchant is the ECPay account the platform signs for (#601). The platform
// is one merchant however orders are split between shops (#205).
type Merchant struct {
	ID      string
	HashKey string
	HashIV  string
	Env     Env
}

// CheckoutURL is the AioCheckOut/V5 endpoint the buyer's browser posts to.
func (m Merchant) CheckoutURL() string {
	if m.Env == Production {
		return "https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5"
	}
	return "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5"
}

var (
	merchantID = regexp.MustCompile(`^[0-9]{1,10}$`)
	hashPart   = regexp.MustCompile(`^[A-Za-z0-9]{16}$`)
)

// Check reports a merchant that can't sign anything: a MerchantID that isn't
// digits (≤ 10) or a HashKey / HashIV that isn't 16 letters and digits.
func (m Merchant) Check() error {
	if !merchantID.MatchString(m.ID) {
		return fmt.Errorf("ECPAY_MERCHANT_ID must be ECPay's numeric merchant ID (up to 10 digits)")
	}
	if !hashPart.MatchString(m.HashKey) {
		return fmt.Errorf("ECPAY_HASH_KEY must be the 16-character HashKey from ECPay's merchant console")
	}
	if !hashPart.MatchString(m.HashIV) {
		return fmt.Errorf("ECPAY_HASH_IV must be the 16-character HashIV from ECPay's merchant console")
	}
	if _, err := ParseEnv(string(m.Env)); err != nil {
		return err
	}
	return nil
}

// sandboxMerchants are the test accounts ECPay publishes in its developer
// docs (AIO payments, the older AIO test shop, logistics). Anyone can sign
// for them, so production refuses each ID and each key / IV.
var sandboxMerchants = []Merchant{
	{ID: "3002607", HashKey: "pwFHCqoQZGmho4w6", HashIV: "EkRm7iFT261dpevs"},
	{ID: "2000132", HashKey: "5294y06JbISpM5x9", HashIV: "v77hoKGq4kWxNNIS"},
	{ID: "2000933", HashKey: "XBERn1YOvpM9nfZc", HashIV: "h1ONHk4P4yqbl5LK"},
}

// IsSandbox reports whether any part of m is one of ECPay's published test
// credentials.
func (m Merchant) IsSandbox() bool {
	for _, s := range sandboxMerchants {
		if m.ID == s.ID || m.HashKey == s.HashKey || m.HashIV == s.HashIV {
			return true
		}
	}
	return false
}
