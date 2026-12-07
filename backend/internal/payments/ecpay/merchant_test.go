package ecpay

import "testing"

func TestParseEnv(t *testing.T) {
	for _, tc := range []struct {
		raw  string
		want Env
		ok   bool
	}{
		{"stage", Stage, true},
		{"production", Production, true},
		{"PRODUCTION ", Production, true},
		{" Stage", Stage, true},
		{"\tstage\n", Stage, true},
		{"", "", false},
		{"prod", "", false},
		{"staging", "", false},
		{"live", "", false},
		{"production2", "", false},
	} {
		got, err := ParseEnv(tc.raw)
		if (err == nil) != tc.ok || got != tc.want {
			t.Errorf("ParseEnv(%q) = %q, %v; want %q, ok=%v", tc.raw, got, err, tc.want, tc.ok)
		}
	}
}

// A merchant whose Env isn't exactly Production (empty, or a value that
// bypassed ParseEnv) must never post to the production cashier.
func TestCheckoutURLFallsBackToStage(t *testing.T) {
	const stage = "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5"
	for _, env := range []Env{"", "PRODUCTION", " production", "prod", "unknown"} {
		if got := (Merchant{Env: env}).CheckoutURL(); got != stage {
			t.Errorf("Env %q: %s, want the stage URL", env, got)
		}
	}
}

func TestIsSandbox(t *testing.T) {
	// Real-looking values that match none of ECPay's published test accounts.
	const (
		realID  = "3123456"
		realKey = "AbCdEfGh12345678"
		realIV  = "ZyXwVuTs87654321"
	)
	if (Merchant{ID: realID, HashKey: realKey, HashIV: realIV}).IsSandbox() {
		t.Fatal("a merchant with no published credential counted as sandbox")
	}
	// Any single published part gives the merchant away, so production can't
	// pair a real ID with a copied test key (or the other way round).
	for _, s := range sandboxMerchants {
		for name, m := range map[string]Merchant{
			"id":  {ID: s.ID, HashKey: realKey, HashIV: realIV},
			"key": {ID: realID, HashKey: s.HashKey, HashIV: realIV},
			"iv":  {ID: realID, HashKey: realKey, HashIV: s.HashIV},
			"all": s,
		} {
			if !m.IsSandbox() {
				t.Errorf("merchant %s: published %s not detected", s.ID, name)
			}
		}
	}
}

func TestMerchantCheck(t *testing.T) {
	good := Merchant{ID: "3123456", HashKey: "AbCdEfGh12345678", HashIV: "ZyXwVuTs87654321", Env: Production}
	if err := good.Check(); err != nil {
		t.Fatalf("good merchant refused: %v", err)
	}
	for name, mutate := range map[string]func(*Merchant){
		"empty id":       func(m *Merchant) { m.ID = "" },
		"letters in id":  func(m *Merchant) { m.ID = "30026O7" },
		"11-digit id":    func(m *Merchant) { m.ID = "12345678901" },
		"short key":      func(m *Merchant) { m.HashKey = "AbCdEfGh1234567" },
		"long key":       func(m *Merchant) { m.HashKey = "AbCdEfGh123456789" },
		"symbol in key":  func(m *Merchant) { m.HashKey = "AbCdEfGh1234567!" },
		"key with space": func(m *Merchant) { m.HashKey = " AbCdEfGh1234567" },
		"short iv":       func(m *Merchant) { m.HashIV = "ZyXw" },
		"non-ascii iv":   func(m *Merchant) { m.HashIV = "ZyXwVuTs8765432０" },
		"empty env":      func(m *Merchant) { m.Env = "" },
		"unknown env":    func(m *Merchant) { m.Env = "live" },
	} {
		m := good
		mutate(&m)
		if err := m.Check(); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}
