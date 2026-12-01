package ecpay

import (
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
	"github.com/underthecea/monicacafe/backend/internal/platform/tz"
)

// OfflineMethod is how a buyer who picked an offline method on ECPay's page
// pays: transfer to a virtual ATM account, a convenience-store payment code,
// or a printed barcode.
type OfflineMethod string

const (
	OfflineATM     OfflineMethod = "ATM"
	OfflineCVS     OfflineMethod = "CVS"
	OfflineBarcode OfflineMethod = "BARCODE"
)

// The RtnCodes ECPay sends to PaymentInfoURL when the number was issued.
const (
	rtnATMIssued  = 2
	rtnCodeIssued = 10100073 // CVS and BARCODE
)

// PaymentInfo is ECPay's verified 取號結果 (PaymentInfoURL POST, #606): what
// the buyer must pay with, and by when. No money has moved yet; the payment
// itself still arrives as a Notification on ReturnURL.
type PaymentInfo struct {
	MerchantTradeNo string
	TradeNo         string
	Method          OfflineMethod
	PaymentType     string // e.g. ATM_TAISHIN, CVS_CVS, BARCODE_BARCODE
	RtnCode         int
	RtnMsg          string
	Amount          money.TWD
	TradeDate       time.Time
	// Issued is the documented success code for Method; the fields below are
	// set (and checked) only then.
	Issued    bool
	ExpiresAt time.Time // ATM: the end of ExpireDate's day, Taipei time
	BankCode  string    // ATM
	VAccount  string    // ATM
	PaymentNo string    // CVS
	Barcodes  [3]string // BARCODE
}

var (
	bankCode = regexp.MustCompile(`^[0-9]{3}$`)
	digits   = regexp.MustCompile(`^[0-9]{5,20}$`)
	cvsCode  = regexp.MustCompile(`^[A-Za-z0-9]{1,20}$`)
	barcode  = regexp.MustCompile(`^[A-Za-z0-9]{1,20}$`)
)

// ParsePaymentInfo checks a PaymentInfoURL form against m and reads it. It
// refuses what ParseNotification refuses, a PaymentType that isn't ATM / CVS /
// BARCODE, and an issued number with missing or malformed details. Answer a
// recorded one with AckOK.
func (m Merchant) ParsePaymentInfo(form url.Values) (PaymentInfo, error) {
	p, err := singleValues(form)
	if err != nil {
		return PaymentInfo{}, notificationErr("%v", err)
	}
	if p["CheckMacValue"] == "" || !Verify(p, m.HashKey, m.HashIV) {
		return PaymentInfo{}, notificationErr("CheckMacValue does not match")
	}
	if p["MerchantID"] != m.ID {
		return PaymentInfo{}, notificationErr("MerchantID %q is not ours", p["MerchantID"])
	}
	in := PaymentInfo{
		MerchantTradeNo: p["MerchantTradeNo"],
		TradeNo:         p["TradeNo"],
		PaymentType:     p["PaymentType"],
		RtnMsg:          p["RtnMsg"],
	}
	if !tradeNo.MatchString(in.MerchantTradeNo) {
		return PaymentInfo{}, notificationErr("MerchantTradeNo %q is malformed", in.MerchantTradeNo)
	}
	if in.TradeNo == "" {
		return PaymentInfo{}, notificationErr("TradeNo is missing")
	}
	method, _, _ := strings.Cut(in.PaymentType, "_")
	switch in.Method = OfflineMethod(method); in.Method {
	case OfflineATM, OfflineCVS, OfflineBarcode:
	default:
		return PaymentInfo{}, notificationErr("PaymentType %q is not ATM, CVS or BARCODE", in.PaymentType)
	}
	if in.RtnCode, err = strconv.Atoi(p["RtnCode"]); err != nil {
		return PaymentInfo{}, notificationErr("RtnCode %q is not a number", p["RtnCode"])
	}
	if in.Amount, err = parseAmount(p["TradeAmt"]); err != nil {
		return PaymentInfo{}, notificationErr("%v", err)
	}
	if in.TradeDate, err = parseDate("TradeDate", p["TradeDate"]); err != nil {
		return PaymentInfo{}, notificationErr("%v", err)
	}
	if in.Method == OfflineATM {
		in.Issued = in.RtnCode == rtnATMIssued
	} else {
		in.Issued = in.RtnCode == rtnCodeIssued
	}
	if !in.Issued {
		return in, nil
	}
	if in.ExpiresAt, err = parseExpire(p["ExpireDate"]); err != nil {
		return PaymentInfo{}, notificationErr("%v", err)
	}
	switch in.Method {
	case OfflineATM:
		in.BankCode, in.VAccount = p["BankCode"], p["vAccount"]
		if !bankCode.MatchString(in.BankCode) || !digits.MatchString(in.VAccount) {
			return PaymentInfo{}, notificationErr("ATM BankCode %q / vAccount %q are malformed", in.BankCode, in.VAccount)
		}
	case OfflineCVS:
		in.PaymentNo = p["PaymentNo"]
		if !cvsCode.MatchString(in.PaymentNo) {
			return PaymentInfo{}, notificationErr("CVS PaymentNo %q is malformed", in.PaymentNo)
		}
	case OfflineBarcode:
		for i := range in.Barcodes {
			in.Barcodes[i] = p[fmt.Sprintf("Barcode%d", i+1)]
			if !barcode.MatchString(in.Barcodes[i]) {
				return PaymentInfo{}, notificationErr("Barcode%d %q is malformed", i+1, in.Barcodes[i])
			}
		}
	}
	return in, nil
}

// parseExpire reads ExpireDate: yyyy/MM/dd HH:mm:ss for CVS / BARCODE, or a
// bare yyyy/MM/dd for ATM, which ECPay accepts until the end of that day.
func parseExpire(raw string) (time.Time, error) {
	if raw == "" {
		return time.Time{}, fmt.Errorf("ExpireDate is missing")
	}
	if t, err := time.ParseInLocation(dateLayout, raw, tz.Taipei); err == nil {
		return t, nil
	}
	d, err := time.ParseInLocation("2006/01/02", raw, tz.Taipei)
	if err != nil {
		return time.Time{}, fmt.Errorf("ExpireDate %q is not yyyy/MM/dd [HH:mm:ss]", raw)
	}
	return d.AddDate(0, 0, 1).Add(-time.Second), nil
}
