// Fuzz targets (#753): the seeds run in every go test; fuzz one with go test -run=^$ -fuzz=FuzzName -fuzztime=30s ./internal/storage

package storage

import (
	"strings"
	"testing"
)

func FuzzImageKey(f *testing.F) {
	const id = "0b3f1c2e-1a2b-4c3d-8e9f-0123456789ab"
	for _, s := range []string{"", "shops/" + id + "/photo-0123456789abcdef01234567.jpg", "coffees/" + id + "/cover-0123456789abcdef01234567m.webp", "coffees/" + id + "/cover-0123456789abcdef01234567m.mid.webp", "shops/" + id + "/photo-0123456789abcdef01234567.thumb.webp", "shops/" + id + "/../x-0123456789abcdef01234567.png", "shops/" + id + "/photo-0123456789abcdef01234567.jpg\n", "shops/" + id + "/photo-0123456789abcdef01234567.jpg?x=1", "咖啡/photo.jpg", "%2e%2e/", "a\\b"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, key string) {
		ImageKeyIn(key)
		ReferenceKey(key)
		if !IsImageKey(key) {
			return
		}
		if strings.ContainsAny(key, "\n?#\\%") || strings.Contains(key, "..") {
			t.Fatalf("IsImageKey accepted %q", key)
		}
		th := ThumbKey(key)
		if !IsThumbKey(th) {
			t.Fatalf("ThumbKey(%q) = %q fails IsThumbKey", key, th)
		}
		stem := key[:strings.LastIndex(key, ".")]
		if got := ReferenceKey(th); got != stem {
			t.Fatalf("ReferenceKey(%q) = %q, want %q", th, got, stem)
		}
		if mid := MidKey(key); mid != "" {
			if !IsMidKey(mid) {
				t.Fatalf("MidKey(%q) = %q fails IsMidKey", key, mid)
			}
			if got := ReferenceKey(mid); got != stem {
				t.Fatalf("ReferenceKey(%q) = %q, want %q", mid, got, stem)
			}
		}
	})
}
