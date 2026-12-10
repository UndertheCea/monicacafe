// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./internal/middleware

package middleware

import (
	"net/netip"
	"testing"
)

func FuzzClientIP(f *testing.F) {
	f.Add("203.0.113.9:443", "198.51.100.7, 10.0.0.2", "10.0.0.0/8, 127.0.0.1")
	f.Add("[::1]:8080", "2001:db8::1", "::1/128")
	f.Add("10.0.0.2:1", "::ffff:1.2.3.4", "::ffff:10.0.0.0/104")
	f.Add("", "", "")
	f.Add("@", "garbage, , ,", "not-an-ip")
	f.Add("127.0.0.1", "１２７.０.０.１", "0.0.0.0/0")
	f.Add("fe80::1%eth0", "fe80::1%eth0", "fe80::/10, 10.0.0.0/33")
	f.Fuzz(func(t *testing.T, remote, xff, prefixes string) {
		proxies, _ := ParsePrefixes(prefixes)
		for _, ip := range []string{ClientIP(remote, []string{xff}, proxies), ClientIP(remote, nil, proxies)} {
			if ip == "" {
				continue
			}
			if _, err := netip.ParseAddr(ip); err != nil {
				t.Fatalf("ClientIP(%q, %q, %q) = %q does not parse: %v", remote, xff, prefixes, ip, err)
			}
		}
	})
}
