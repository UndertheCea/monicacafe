package graph_test

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/graph"
	"github.com/underthecea/monicacafe/backend/internal/storage"
)

// testMedia configures uploads for the integration server. With
// TEST_S3_ENDPOINT (+ TEST_S3_ACCESS_KEY / TEST_S3_SECRET_KEY / TEST_S3_BUCKET)
// set, it targets a real S3-compatible store and TestImageUploads also PUTs a
// file; otherwise it signs for a fake host and only the API is exercised.
func testMedia(t *testing.T) *storage.Media {
	t.Helper()
	cfg := storage.Config{Endpoint: "http://media.test", Bucket: "media", AccessKey: "test-ak", SecretKey: "test-sk"}
	if ep := os.Getenv("TEST_S3_ENDPOINT"); ep != "" {
		cfg = storage.Config{
			Endpoint: ep, Bucket: os.Getenv("TEST_S3_BUCKET"),
			AccessKey: os.Getenv("TEST_S3_ACCESS_KEY"), SecretKey: os.Getenv("TEST_S3_SECRET_KEY"),
		}
	}
	m, err := storage.New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

// TestImageUploads covers createImageUpload and the image-URL rules on
// updateShop / updateCoffee. Requires TEST_DATABASE_URL.
func TestImageUploads(t *testing.T) {
	url, _ := newTestServer(t)
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	seller, _ := register(t, url, "useller+"+run+"@example.com")
	other, _ := register(t, url, "uother+"+run+"@example.com")
	anon := &gqlClient{t: t, url: url}

	var shop struct{ CreateShop struct{ ID string } }
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "uploads-" + run, "name": "上傳測試", "description": "", "city": "台南市"}}, &shop)
	shopID := shop.CreateShop.ID

	var refs struct {
		OriginCountries   []struct{ ID string }
		ProcessingMethods []struct{ ID string }
	}
	anon.mustDo(`{ originCountries { id } processingMethods { id } }`, nil, &refs)
	var co struct{ CreateCoffee struct{ ID string } }
	seller.mustDo(`mutation($in: CreateCoffeeInput!) { createCoffee(input: $in) { id } }`,
		map[string]any{"in": withEssentials(t, map[string]any{
			"name": "Upload Test", "description": "", "roastLevel": "LIGHT", "flavorNotes": []string{"Citrus"},
			"originCountryId": refs.OriginCountries[0].ID, "processingMethodId": refs.ProcessingMethods[0].ID,
			"variants": []map[string]any{{"grind": "WHOLE_BEAN", "weightG": 200, "priceTwd": 400, "stock": 1}},
		})}, &co)
	coffeeID := co.CreateCoffee.ID

	const uploadQ = `mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { uploadUrl publicUrl headers { name value } expiresAt } }`
	in := func(kind, target, ct string, size int) map[string]any {
		return map[string]any{"in": map[string]any{"kind": kind, "targetId": target, "contentType": ct, "byteSize": size}}
	}

	// ── Validation & authorisation ──────────────────────────────────────────
	anon.expectCode(graph.CodeUnauthenticated, uploadQ, in("SHOP_LOGO", shopID, "image/png", 100))
	other.expectCode(graph.CodeForbidden, uploadQ, in("SHOP_LOGO", shopID, "image/png", 100))
	other.expectCode(graph.CodeNotFound, uploadQ, in("COFFEE_PHOTO", coffeeID, "image/png", 100))
	seller.expectCode(graph.CodeNotFound, uploadQ, in("COFFEE_PHOTO", shopID, "image/png", 100))
	seller.expectCode(graph.CodeBadInput, uploadQ, in("SHOP_LOGO", shopID, "image/gif", 100))
	seller.expectCode(graph.CodeBadInput, uploadQ, in("SHOP_LOGO", shopID, "image/svg+xml", 100))
	seller.expectCode(graph.CodeBadInput, uploadQ, in("SHOP_LOGO", shopID, "image/png", storage.MaxImageBytes+1))
	seller.expectCode(graph.CodeBadInput, uploadQ, in("SHOP_LOGO", shopID, "image/png", 0))

	type upload struct {
		UploadURL, PublicURL string
		Headers              []struct{ Name, Value string }
	}
	var logo struct{ CreateImageUpload upload }
	img := []byte("\x89PNG\r\n\x1a\nnot-really-a-png-" + run)
	seller.mustDo(uploadQ, in("SHOP_LOGO", shopID, "image/png", len(img)), &logo)
	lu := logo.CreateImageUpload
	if !strings.Contains(lu.PublicURL, "/shops/"+shopID+"/logo-") || !strings.HasSuffix(lu.PublicURL, ".png") ||
		!strings.Contains(lu.UploadURL, "X-Amz-Signature=") || len(lu.Headers) != 1 || lu.Headers[0].Value != "image/png" {
		t.Fatalf("unexpected upload: %+v", lu)
	}

	// Optional: a real PUT + public GET when an S3-compatible store is configured.
	if os.Getenv("TEST_S3_ENDPOINT") != "" {
		put := func(body []byte) int {
			req, _ := http.NewRequest(http.MethodPut, lu.UploadURL, bytes.NewReader(body))
			req.Header.Set("Content-Type", "image/png")
			res, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			return res.StatusCode
		}
		if code := put(append(img, 'x')); code < 400 {
			t.Fatalf("PUT with a different size than signed must fail, got %d", code)
		}
		if code := put(img); code != http.StatusOK {
			t.Fatalf("PUT = %d", code)
		}
		res, err := http.Get(lu.PublicURL)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != http.StatusOK || !bytes.Equal(got, img) {
			t.Fatalf("GET public URL = %d, %q", res.StatusCode, got)
		}
	}

	// ── Ids in another spelling (#333) ──────────────────────────────────────
	// uuid.Parse and Postgres accept upper case and braces; keys are always
	// built from the canonical id, so thumbnails and the sweep recognise them.
	const thumbQ = `mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { publicUrl thumbnail { publicUrl } } }`
	for _, tc := range []struct{ kind, target, want string }{
		{"SHOP_LOGO", strings.ToUpper(shopID), "/shops/" + shopID + "/logo-"},
		{"SHOP_BANNER", "{" + shopID + "}", "/shops/" + shopID + "/banner-"},
		{"COFFEE_PHOTO", strings.ToUpper(coffeeID), "/coffees/" + coffeeID + "/photo-"},
		{"COFFEE_PHOTO", strings.ReplaceAll(coffeeID, "-", ""), "/coffees/" + coffeeID + "/photo-"},
	} {
		var got struct {
			CreateImageUpload struct {
				PublicURL string
				Thumbnail *struct{ PublicURL string }
			}
		}
		v := in(tc.kind, tc.target, "image/jpeg", 1000)
		v["in"].(map[string]any)["thumbnailByteSize"] = 500
		seller.mustDo(thumbQ, v, &got)
		u := got.CreateImageUpload
		if !strings.Contains(u.PublicURL, tc.want) || u.Thumbnail == nil || !strings.HasSuffix(u.Thumbnail.PublicURL, ".thumb.webp") {
			t.Fatalf("%s %s: key not canonical: %+v", tc.kind, tc.target, u)
		}
	}
	// A mid-size (#698): the key carries the marker, the derived URL is never saveable.
	var midUp struct {
		CreateImageUpload struct {
			PublicURL string
			Mid       *struct{ PublicURL string }
		}
	}
	const midQ = `mutation($in: ImageUploadInput!) { createImageUpload(input: $in) { publicUrl mid { publicUrl } } }`
	mv := in("COFFEE_PHOTO", coffeeID, "image/webp", 1000)
	mv["in"].(map[string]any)["midByteSize"] = 800
	seller.mustDo(midQ, mv, &midUp)
	if mu := midUp.CreateImageUpload; mu.Mid == nil || !strings.HasSuffix(mu.PublicURL, "m.webp") || mu.Mid.PublicURL != strings.TrimSuffix(mu.PublicURL, ".webp")+".mid.webp" {
		t.Fatalf("mid-size upload: %+v", midUp)
	}
	mv["in"].(map[string]any)["midByteSize"] = 2 << 20
	seller.expectCode(graph.CodeBadInput, midQ, mv)
	// Saving through an id in another spelling checks against the canonical prefix.
	var upper struct {
		UpdateShop struct{ LogoURL *string }
	}
	seller.mustDo(`mutation($id: ID!, $in: UpdateShopInput!) { updateShop(id: $id, input: $in) { logoUrl } }`,
		map[string]any{"id": strings.ToUpper(shopID), "in": map[string]any{"logoUrl": lu.PublicURL}}, &upper)
	if upper.UpdateShop.LogoURL == nil || *upper.UpdateShop.LogoURL != lu.PublicURL {
		t.Fatalf("logo via upper-case id not saved: %+v", upper)
	}

	// ── Saving URLs ─────────────────────────────────────────────────────────
	const shopQ = `mutation($id: ID!, $in: UpdateShopInput!) { updateShop(id: $id, input: $in) { logoUrl bannerUrl } }`
	seller.expectCode(graph.CodeBadInput, shopQ, map[string]any{"id": shopID, "in": map[string]any{"logoUrl": "https://cdn.example.com/logo.png"}})
	// A path under the shop's own prefix that createImageUpload never issued (#410).
	ownDir := lu.PublicURL[:strings.LastIndex(lu.PublicURL, "/")+1]
	for _, bad := range []string{ownDir + "x.html", ownDir + "whatever", strings.TrimSuffix(lu.PublicURL, ".png") + ".thumb.webp"} {
		seller.expectCode(graph.CodeBadInput, shopQ, map[string]any{"id": shopID, "in": map[string]any{"logoUrl": bad}})
	}
	// A URL issued for a coffee can't become the shop logo.
	var photo struct{ CreateImageUpload upload }
	seller.mustDo(uploadQ, in("COFFEE_PHOTO", coffeeID, "image/webp", 2048), &photo)
	seller.expectCode(graph.CodeBadInput, shopQ, map[string]any{"id": shopID, "in": map[string]any{"bannerUrl": photo.CreateImageUpload.PublicURL}})

	var saved struct {
		UpdateShop struct{ LogoURL, BannerURL *string }
	}
	seller.mustDo(shopQ, map[string]any{"id": shopID, "in": map[string]any{"logoUrl": lu.PublicURL}}, &saved)
	if saved.UpdateShop.LogoURL == nil || *saved.UpdateShop.LogoURL != lu.PublicURL {
		t.Fatalf("logo not saved: %+v", saved)
	}
	seller.mustDo(shopQ, map[string]any{"id": shopID, "in": map[string]any{"name": "上傳測試 2"}}, &saved)
	if saved.UpdateShop.LogoURL == nil {
		t.Fatal("unrelated update cleared the logo")
	}
	seller.mustDo(shopQ, map[string]any{"id": shopID, "in": map[string]any{"logoUrl": ""}}, &saved)
	if saved.UpdateShop.LogoURL != nil {
		t.Fatalf("empty logoUrl must clear it: %+v", saved)
	}

	const coffeeQ = `mutation($id: ID!, $urls: [String!]) { updateCoffee(id: $id, input: {imageUrls: $urls}) { imageUrls } }`
	seller.expectCode(graph.CodeBadInput, coffeeQ, map[string]any{"id": coffeeID, "urls": []string{lu.PublicURL}})
	seller.expectCode(graph.CodeBadInput, coffeeQ, map[string]any{"id": coffeeID, "urls": []string{"javascript:alert(1)"}})
	var urls []string
	for range 9 {
		var p struct{ CreateImageUpload upload }
		seller.mustDo(uploadQ, in("COFFEE_PHOTO", coffeeID, "image/jpeg", 1000), &p)
		urls = append(urls, p.CreateImageUpload.PublicURL)
	}
	seller.expectCode(graph.CodeBadInput, coffeeQ, map[string]any{"id": coffeeID, "urls": urls})
	var gallery struct{ UpdateCoffee struct{ ImageUrls []string } }
	seller.mustDo(coffeeQ, map[string]any{"id": coffeeID, "urls": []string{urls[1], urls[0], urls[1]}}, &gallery)
	if g := gallery.UpdateCoffee.ImageUrls; len(g) != 2 || g[0] != urls[1] || g[1] != urls[0] {
		t.Fatalf("gallery order/dedupe wrong: %v", g)
	}
	seller.mustDo(coffeeQ, map[string]any{"id": coffeeID, "urls": []string{}}, &gallery)
	if len(gallery.UpdateCoffee.ImageUrls) != 0 {
		t.Fatalf("[] must clear the gallery: %v", gallery.UpdateCoffee.ImageUrls)
	}

	// expectedImageUrls (#1098): a save from a tab that loaded an older
	// gallery is refused, so photos added elsewhere aren't dropped.
	const guardedQ = `mutation($id: ID!, $urls: [String!], $want: [String!]) {
		updateCoffee(id: $id, input: {imageUrls: $urls, expectedImageUrls: $want}) { imageUrls } }`
	seller.mustDo(guardedQ, map[string]any{"id": coffeeID, "urls": []string{urls[0]}, "want": []string{}}, &gallery)
	// Another device adds a photo; this tab still believes [urls[0]].
	seller.mustDo(guardedQ, map[string]any{"id": coffeeID, "urls": []string{urls[0], urls[2]}, "want": []string{urls[0]}}, &gallery)
	r := seller.do(guardedQ, map[string]any{"id": coffeeID, "urls": []string{}, "want": []string{urls[0]}}, nil)
	if len(r.Errors) == 0 || r.Errors[0].Extensions["code"] != graph.CodeConflict || r.Errors[0].Extensions["field"] != "imageUrls" {
		t.Fatalf("stale gallery save: want CONFLICT on imageUrls, got %+v", r.Errors)
	}
	var now struct{ Coffee struct{ ImageUrls []string } }
	seller.mustDo(`query($id: ID!) { coffee(id: $id) { imageUrls } }`, map[string]any{"id": coffeeID}, &now)
	if g := now.Coffee.ImageUrls; len(g) != 2 || g[0] != urls[0] || g[1] != urls[2] {
		t.Fatalf("refused save changed the gallery: %v", g)
	}
	// The order matters too, and the expectation needs a new gallery.
	seller.expectCode(graph.CodeConflict, guardedQ, map[string]any{"id": coffeeID, "urls": []string{}, "want": []string{urls[2], urls[0]}})
	seller.expectCode(graph.CodeBadInput, `mutation($id: ID!) { updateCoffee(id: $id, input: {name: "x", expectedImageUrls: []}) { id } }`,
		map[string]any{"id": coffeeID})
	other.expectCode(graph.CodeNotFound, guardedQ, map[string]any{"id": coffeeID, "urls": []string{}, "want": []string{urls[0], urls[2]}})
	seller.mustDo(guardedQ, map[string]any{"id": coffeeID, "urls": []string{urls[2]}, "want": []string{urls[0], urls[2]}}, &gallery)
	if g := gallery.UpdateCoffee.ImageUrls; len(g) != 1 || g[0] != urls[2] {
		t.Fatalf("current expectation must save: %v", g)
	}
}
