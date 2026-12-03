package config

import (
	"os"
	"strings"
	"testing"
)

func TestMetricsListen(t *testing.T) {
	tests := []struct {
		name    string
		addr    string
		port    string
		want    string
		wantErr bool
	}{
		{"disabled", "", "4000", "", false},
		{"blank is disabled", "  ", "4000", "", false},
		{"all interfaces", ":9100", "4000", ":9100", false},
		{"loopback", "127.0.0.1:9100", "4000", "127.0.0.1:9100", false},
		{"ipv6", "[::1]:9100", "4000", "[::1]:9100", false},
		{"no port", "localhost", "4000", "", true},
		{"port zero", ":0", "4000", "", true},
		{"port too large", ":70000", "4000", "", true},
		{"not a number", ":metrics", "4000", "", true},
		{"same as the API port", ":4000", "4000", "", true},
		{"same port, leading zero", ":04000", "4000", "", true},
		{"same port, PORT with leading zero", ":4000", "04000", "", true},
	}
	for _, tc := range tests {
		got, err := Config{MetricsAddr: tc.addr, Port: tc.port}.MetricsListen()
		if got != tc.want || (err != nil) != tc.wantErr {
			t.Errorf("%s: MetricsListen(%q) = %q, %v; want %q, err=%v", tc.name, tc.addr, got, err, tc.want, tc.wantErr)
		}
	}
}

func TestObservabilityDefaultsAndValidation(t *testing.T) {
	t.Setenv("METRICS_ADDR", "")
	os.Unsetenv("METRICS_ADDR") // t.Setenv restores it after the test
	t.Setenv("SENTRY_DSN", "")
	c := Load()
	if c.MetricsAddr != "127.0.0.1:9100" || c.SentryDSN != "" {
		t.Fatalf("defaults: metrics %q dsn %q", c.MetricsAddr, c.SentryDSN)
	}
	// Set but empty turns metrics off (#359).
	t.Setenv("METRICS_ADDR", "")
	if addr, err := Load().MetricsListen(); addr != "" || err != nil {
		t.Fatalf("METRICS_ADDR= should disable metrics, got %q, %v", addr, err)
	}
	t.Setenv("METRICS_ADDR", ":9200")
	t.Setenv("SENTRY_DSN", "https://k@o1.ingest.sentry.io/5")
	t.Setenv("SENTRY_RELEASE", "abc")
	c = Load()
	if c.MetricsAddr != ":9200" || c.SentryDSN == "" || c.SentryRelease != "abc" {
		t.Fatalf("overrides not read: %+v", c)
	}

	tests := []struct {
		name    string
		edit    func(*Config)
		wantErr bool
	}{
		{"valid", func(*Config) {}, false},
		{"metrics off", func(c *Config) { c.MetricsAddr = "" }, false},
		{"bad metrics addr", func(c *Config) { c.MetricsAddr = "nine-thousand" }, true},
		{"bad dsn", func(c *Config) { c.SentryDSN = "not-a-dsn" }, true},
		{"good dsn", func(c *Config) { c.SentryDSN = "https://k@o1.ingest.sentry.io/5" }, false},
	}
	for _, tc := range tests {
		cfg := goodProd()
		cfg.Port = "4000"
		tc.edit(&cfg)
		if err := cfg.Validate(); (err != nil) != tc.wantErr {
			t.Errorf("%s: Validate() = %v, want error=%v", tc.name, err, tc.wantErr)
		}
	}
}

func TestListenPort(t *testing.T) {
	tests := []struct {
		port    string
		want    int
		wantErr bool
	}{
		{"4000", 4000, false},
		{" 8080 ", 8080, false},
		{"1", 1, false},
		{"65535", 65535, false},
		{"04000", 4000, false},
		{"", 0, true},
		{"0", 0, true},
		{"65536", 0, true},
		{"-1", 0, true},
		{"+4000", 0, true},
		{":4000", 0, true},
		{"abc", 0, true},
		{"4000/tcp", 0, true},
	}
	for _, tc := range tests {
		got, err := Config{Port: tc.port}.ListenPort()
		if got != tc.want || (err != nil) != tc.wantErr {
			t.Errorf("ListenPort(%q) = %d, %v; want %d, err=%v", tc.port, got, err, tc.want, tc.wantErr)
		}
	}
	if err := (Config{AppEnv: "development", Port: "abc"}).Validate(); err == nil || !strings.Contains(err.Error(), "PORT") {
		t.Errorf("Validate with PORT=abc = %v; want a PORT error", err)
	}
}
