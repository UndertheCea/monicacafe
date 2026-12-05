package main

import (
	"net/http"
	"testing"
	"time"
)

func TestNewMetricsServerTimeouts(t *testing.T) {
	srv := newMetricsServer("127.0.0.1:9100", http.NewServeMux())
	if srv.Addr != "127.0.0.1:9100" || srv.Handler == nil {
		t.Fatalf("addr/handler not set: %q %v", srv.Addr, srv.Handler)
	}
	tests := []struct {
		name string
		got  time.Duration
		want time.Duration
	}{
		{"ReadHeaderTimeout", srv.ReadHeaderTimeout, 5 * time.Second},
		{"ReadTimeout", srv.ReadTimeout, 10 * time.Second},
		{"WriteTimeout", srv.WriteTimeout, 15 * time.Second},
		{"IdleTimeout", srv.IdleTimeout, 60 * time.Second},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if tt.got <= 0 {
				t.Fatalf("%s must be non-zero, got %v", tt.name, tt.got)
			}
			if tt.got != tt.want {
				t.Fatalf("%s = %v, want %v", tt.name, tt.got, tt.want)
			}
		})
	}
}
