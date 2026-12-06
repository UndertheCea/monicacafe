package storage

import (
	"strings"
	"testing"
	"time"
)

func TestMidKey(t *testing.T) {
	const midShop = "shops/0b6f9a5e-3c1d-4e2f-9a8b-7c6d5e4f3a2b/logo-0123456789abcdef01234567m.jpg"
	const midOnly = "coffees/1c7a0b6f-4d2e-4f30-8b9c-8d7e6f5a4b3c/photo-89abcdef0123456789abcdefm.mid.webp"
	cases := []struct {
		name, in, mid, ref string
	}{
		{"old original has no mid-size", shopKey, "", shopKey},
		{"old webp original has no mid-size", coffeeKey, "", coffeeKey},
		{"marked original", midShop, "shops/0b6f9a5e-3c1d-4e2f-9a8b-7c6d5e4f3a2b/logo-0123456789abcdef01234567m.mid.webp", midShop},
		{"foreign key", "shops/readme.txt", "", "shops/readme.txt"},
		{"a mid-size has no mid-size", midOnly, "", "coffees/1c7a0b6f-4d2e-4f30-8b9c-8d7e6f5a4b3c/photo-89abcdef0123456789abcdefm"},
	}
	for _, c := range cases {
		if got := MidKey(c.in); got != c.mid {
			t.Errorf("%s: MidKey(%q) = %q, want %q", c.name, c.in, got, c.mid)
		}
		if got := ReferenceKey(c.in); got != c.ref {
			t.Errorf("%s: ReferenceKey(%q) = %q, want %q", c.name, c.in, got, c.ref)
		}
		if c.mid == "" {
			continue
		}
		stem := c.in[:strings.LastIndex(c.in, ".")]
		if !IsMidKey(c.mid) || IsMidKey(c.in) || ImageKeyIn(c.mid) != "" || IsImageKey(c.mid) {
			t.Errorf("%s: %q must be a mid key and never a saveable image key", c.name, c.mid)
		}
		if ReferenceKey(c.mid) != stem || ReferenceKey(ThumbKey(c.in)) != stem {
			t.Errorf("%s: mid and thumbnail must reference the original's stem", c.name)
		}
		if !IsImageKey(c.in) {
			t.Errorf("%s: a marked original is still a saveable image key", c.name)
		}
	}
}

func TestNewMidKey(t *testing.T) {
	prefix := ShopPrefix("0b6f9a5e-3c1d-4e2f-9a8b-7c6d5e4f3a2b")
	for _, ext := range []string{"jpg", "png", "webp"} {
		k, err := NewMidKey(prefix, "logo", ext)
		if err != nil || !IsImageKey(k) || MidKey(k) == "" || ThumbKey(k) == "" || !strings.HasSuffix(k, "m."+ext) {
			t.Errorf("NewMidKey(%s) = %q, %v", ext, k, err)
		}
		plain, err := NewKey(prefix, "logo", ext)
		if err != nil || MidKey(plain) != "" {
			t.Errorf("a plain key %q must have no mid-size", plain)
		}
	}
}

func TestOrphansIncludesMidSizes(t *testing.T) {
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	mid := MidKey(strings.Replace(shopKey, ".jpg", "m.jpg", 1))
	cases := []struct {
		name string
		obj  Object
		want int
	}{
		{"old mid-size is a candidate", Object{mid, now.Add(-48 * time.Hour)}, 1},
		{"young mid-size is kept", Object{mid, now.Add(-time.Hour)}, 0},
	}
	for _, c := range cases {
		if got := Orphans([]Object{c.obj}, nil, now, 24*time.Hour); len(got) != c.want {
			t.Errorf("%s: Orphans = %v", c.name, got)
		}
	}
}
