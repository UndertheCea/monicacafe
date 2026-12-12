package graph

import (
	"errors"
	"strings"
	"testing"

	"github.com/underthecea/monicacafe/backend/internal/storage"
)

const (
	testShopA   = "11111111-1111-4111-8111-111111111111"
	testShopB   = "22222222-2222-4222-8222-222222222222"
	testCoffeeA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	testCoffeeB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	testHex24   = "0123456789abcdef01234567"
	testPublic  = "http://localhost/media"
)

func testMediaResolver(t *testing.T) *Resolver {
	t.Helper()
	m, err := storage.New(storage.Config{Endpoint: "http://localhost", Bucket: "media", AccessKey: "ak", SecretKey: "sk"})
	if err != nil || m == nil {
		t.Fatalf("storage.New = %v, %v", m, err)
	}
	return &Resolver{Media: m}
}

func mediaKeyURL(prefix, name string) string { return testPublic + "/" + prefix + name }

func wantBadInputField(t *testing.T, err error, field string) {
	t.Helper()
	var ae *apiError
	if !errors.As(err, &ae) {
		t.Fatalf("error = %v (%T), want *apiError", err, err)
	}
	if ae.code != CodeBadInput || ae.field != field {
		t.Fatalf("error code/field = %q/%q, want %q/%q", ae.code, ae.field, CodeBadInput, field)
	}
}

func TestMediaURL(t *testing.T) {
	r := testMediaResolver(t)
	shop := storage.ShopPrefix(testShopA)
	valid := mediaKeyURL(shop, "logo-"+testHex24+".jpg")
	validMid := mediaKeyURL(shop, "logo-"+testHex24+"m.png")
	str := func(s string) *string { return &s }

	tests := []struct {
		name    string
		media   bool
		in      *string
		want    *string // nil with wantErr false means "unchanged"
		wantErr bool
	}{
		{name: "nil is unchanged", media: true, in: nil},
		{name: "empty clears", media: true, in: str(""), want: str("")},
		{name: "whitespace clears", media: true, in: str(" \t\n "), want: str("")},
		{name: "empty clears even when media is not configured", media: false, in: str(""), want: str("")},
		{name: "valid accepted", media: true, in: str(valid), want: str(valid)},
		{name: "valid is trimmed", media: true, in: str("  " + valid + "\n"), want: str(valid)},
		{name: "valid with mid marker accepted", media: true, in: str(validMid), want: str(validMid)},
		{name: "media not configured", media: false, in: str(valid), wantErr: true},
		{name: "foreign host", media: true, in: str("https://evil.example/media/" + shop + "logo-" + testHex24 + ".jpg"), wantErr: true},
		{name: "same host other bucket", media: true, in: str("http://localhost/other/" + shop + "logo-" + testHex24 + ".jpg"), wantErr: true},
		{name: "other shop prefix", media: true, in: str(mediaKeyURL(storage.ShopPrefix(testShopB), "logo-"+testHex24+".jpg")), wantErr: true},
		{name: "coffee prefix for a shop", media: true, in: str(mediaKeyURL(storage.CoffeePrefix(testCoffeeA), "photo-"+testHex24+".jpg")), wantErr: true},
		{name: "dot dot", media: true, in: str(mediaKeyURL(shop, "../"+testShopB+"/logo-"+testHex24+".jpg")), wantErr: true},
		{name: "question mark", media: true, in: str(valid + "?x=1"), wantErr: true},
		{name: "fragment", media: true, in: str(valid + "#x"), wantErr: true},
		{name: "thumb derivative", media: true, in: str(mediaKeyURL(shop, "logo-"+testHex24+".thumb.webp")), wantErr: true},
		{name: "mid derivative", media: true, in: str(mediaKeyURL(shop, "logo-"+testHex24+".mid.webp")), wantErr: true},
		{name: "not an image extension", media: true, in: str(mediaKeyURL(shop, "logo-"+testHex24+".gif")), wantErr: true},
		{name: "random name", media: true, in: str(mediaKeyURL(shop, "logo.jpg")), wantErr: true},
		{name: "over length cap", media: true, in: str(valid + strings.Repeat("a", 2048)), wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rr := r
			if !tt.media {
				rr = &Resolver{}
			}
			got, err := rr.mediaURL("logoUrl", tt.in, shop)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("got %v, want error", got)
				}
				if got != nil {
					t.Fatalf("got %q with error, want nil", *got)
				}
				wantBadInputField(t, err, "logoUrl")
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if (got == nil) != (tt.want == nil) || (got != nil && *got != *tt.want) {
				t.Fatalf("got %v, want %v", got, tt.want)
			}
		})
	}
}

func TestCheckMediaURLLengthCap(t *testing.T) {
	r := testMediaResolver(t)
	shop := storage.ShopPrefix(testShopA)
	// A URL longer than 2048 bytes is refused even though no key shape check
	// would otherwise fail on length alone.
	long := mediaKeyURL(shop, "logo-"+testHex24+".jpg")
	if err := r.checkMediaURL("coverUrl", long, shop); err != nil {
		t.Fatalf("short URL refused: %v", err)
	}
	long = testPublic + "/" + shop + strings.Repeat("a", 2100) + "-" + testHex24 + ".jpg"
	wantBadInputField(t, r.checkMediaURL("coverUrl", long, shop), "coverUrl")
}

func TestCoffeeImageURLs(t *testing.T) {
	r := testMediaResolver(t)
	img := func(coffee string, i int) string {
		return mediaKeyURL(storage.CoffeePrefix(coffee), "photo-"+strings.Repeat(string(rune(0x30+i)), 24)+".jpg")
	}
	var nine, eight []string
	for i := 0; i < 9; i++ {
		nine = append(nine, img(testCoffeeA, i))
	}
	eight = nine[:8]

	tests := []struct {
		name    string
		in      []string
		want    []string
		wantNil bool
		wantErr bool
	}{
		{name: "nil is unchanged", in: nil, wantNil: true},
		{name: "empty clears", in: []string{}, want: []string{}},
		{name: "single valid", in: []string{img(testCoffeeA, 0)}, want: []string{img(testCoffeeA, 0)}},
		{name: "order kept", in: []string{img(testCoffeeA, 1), img(testCoffeeA, 0)}, want: []string{img(testCoffeeA, 1), img(testCoffeeA, 0)}},
		{name: "duplicates collapse", in: []string{img(testCoffeeA, 0), img(testCoffeeA, 0), img(testCoffeeA, 1)}, want: []string{img(testCoffeeA, 0), img(testCoffeeA, 1)}},
		{name: "whitespace trimmed then deduplicated", in: []string{" " + img(testCoffeeA, 0) + "\t", img(testCoffeeA, 0)}, want: []string{img(testCoffeeA, 0)}},
		{name: "eight is allowed", in: eight, want: eight},
		{name: "nine distinct refused", in: nine, wantErr: true},
		{name: "nine with duplicates collapses to eight", in: append(append([]string{}, eight...), eight[0]), want: eight},
		{name: "other coffee refused", in: []string{img(testCoffeeA, 0), img(testCoffeeB, 1)}, wantErr: true},
		{name: "shop image refused", in: []string{mediaKeyURL(storage.ShopPrefix(testShopA), "logo-"+testHex24+".jpg")}, wantErr: true},
		{name: "foreign host refused", in: []string{"https://evil.example/photo.jpg"}, wantErr: true},
		{name: "blank entry refused", in: []string{""}, wantErr: true},
		{name: "thumb derivative refused", in: []string{mediaKeyURL(storage.CoffeePrefix(testCoffeeA), "photo-"+testHex24+".thumb.webp")}, wantErr: true},
		{name: "query refused", in: []string{img(testCoffeeA, 0) + "?a=b"}, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := r.coffeeImageURLs(tt.in, testCoffeeA)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("got %v, want error", got)
				}
				wantBadInputField(t, err, "imageUrls")
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if tt.wantNil {
				if got != nil {
					t.Fatalf("got %v, want nil", got)
				}
				return
			}
			if got == nil || len(got) != len(tt.want) {
				t.Fatalf("got %v, want %v", got, tt.want)
			}
			for i := range got {
				if got[i] != tt.want[i] {
					t.Fatalf("got %v, want %v", got, tt.want)
				}
			}
		})
	}

	t.Run("media not configured", func(t *testing.T) {
		_, err := (&Resolver{}).coffeeImageURLs([]string{img(testCoffeeA, 0)}, testCoffeeA)
		wantBadInputField(t, err, "imageUrls")
	})
	t.Run("media not configured but empty list clears", func(t *testing.T) {
		got, err := (&Resolver{}).coffeeImageURLs([]string{}, testCoffeeA)
		if err != nil || got == nil || len(got) != 0 {
			t.Fatalf("got %v, %v", got, err)
		}
	})
}
