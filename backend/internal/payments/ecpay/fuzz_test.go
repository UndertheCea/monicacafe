// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./internal/payments/ecpay

package ecpay

import (
	"net/url"
	"strings"
	"testing"
)

func FuzzCheckMacValue(f *testing.F) {
	f.Add("MerchantID", "3002607", "ItemName", "Apple 手機殼", "pwFHCqoQZGmho4w6", "EkRm7iFT261dpevs")
	f.Add("", "", "", "", "", "")
	f.Add("a", "ＡＢ 100%", "A", "~!*()-_.", "ｋｅｙ", "iv&=")
	f.Add("CheckMacValue", "x", "TradeDesc", "促銷方案\n", "k", "i")
	f.Fuzz(func(t *testing.T, k1, v1, k2, v2, key, iv string) {
		p := map[string]string{k1: v1, k2: v2}
		mac := CheckMacValue(p, key, iv)
		if mac != strings.ToUpper(mac) {
			t.Fatalf("CheckMacValue %q is not upper-case", mac)
		}
		p["CheckMacValue"] = mac
		if !Verify(p, key, iv) {
			t.Fatalf("Verify rejects its own MAC for %v", p)
		}
	})
}

func FuzzParseForms(f *testing.F) {
	f.Add(uint8(0), "1", "交易成功", "2612020030051234", "1280", "2026/12/02 00:31:40", "MC20261201ABCDEF1234", "812", "9103522850913757", "2026/12/05")
	f.Add(uint8(1), "2", "Get VirtualAccount Succeeded", "1", "0", "", "MC1", "", "", "")
	f.Add(uint8(2), "10100073", "Get CVS Code Succeeded.", "T", "-5", "2026/12/09 00:30:05", "MC20261201ABCDEF1234", "", "LLL22251222", "2026/12/09 00:30:05")
	f.Add(uint8(3), "10100073", "x", "T", "９９", "2026/13/45 99:99:99", "MC20261201ABCDEF1234", "", "151209608", "bad")
	f.Add(uint8(4), "", "", "", "", "", "", "", "", "")
	f.Fuzz(func(t *testing.T, kind uint8, rtn, msg, tradeNo, amt, date, mtn, a, b, expire string) {
		p := map[string]string{
			"MerchantID": stage.ID, "MerchantTradeNo": mtn, "RtnCode": rtn, "RtnMsg": msg, "TradeNo": tradeNo,
			"TradeAmt": amt, "PaymentDate": date, "TradeDate": date, "SimulatePaid": "0", "ExpireDate": expire,
		}
		switch kind % 4 {
		case 0:
			p["PaymentType"] = "ATM_TAISHIN"
			p["BankCode"], p["vAccount"] = a, b
		case 1:
			p["PaymentType"] = "CVS_CVS"
			p["PaymentNo"] = b
		case 2:
			p["PaymentType"] = "BARCODE_BARCODE"
			p["Barcode1"], p["Barcode2"], p["Barcode3"] = a, b, tradeNo
		default:
			p["PaymentType"] = "Credit_CreditCard"
			p["SimulatePaid"] = a
		}
		p["CheckMacValue"] = CheckMacValue(p, stage.HashKey, stage.HashIV)
		form := url.Values{}
		for k, v := range p {
			form.Set(k, v)
		}
		stage.ParseNotification(form)
		stage.ParsePaymentInfo(form)
	})
}
