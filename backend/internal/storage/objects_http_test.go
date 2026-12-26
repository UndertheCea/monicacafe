// HTTP behaviour of the object calls (#943), against a fake store.

package storage

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// fakeStore returns a Media whose internal endpoint is a test server running h.
// The browser-facing endpoint is unreachable, so a call that used it would fail.
func fakeStore(t *testing.T, h http.HandlerFunc) *Media {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	m, err := New(Config{
		Endpoint: "http://public.invalid", InternalEndpoint: srv.URL,
		Bucket: "media", AccessKey: "ak", SecretKey: "sk",
	})
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func reply(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

// objectCalls are the three exported calls that go through do.
var objectCalls = []struct {
	name string
	call func(context.Context, *Media) error
}{
	{"list", func(ctx context.Context, m *Media) error {
		_, _, err := m.ListObjects(ctx, "shops/", "")
		return err
	}},
	{"ping", func(ctx context.Context, m *Media) error { return m.Ping(ctx) }},
	{"delete", func(ctx context.Context, m *Media) error { return m.DeleteObject(ctx, shopKey) }},
}

func TestObjectCallStatuses(t *testing.T) {
	const emptyList = `<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>`
	cases := []struct {
		status           int
		listOK, deleteOK bool // listOK covers ListObjects and Ping
	}{
		{http.StatusOK, true, true},
		{http.StatusCreated, false, false},
		{http.StatusAccepted, false, false},
		{http.StatusNoContent, false, true},
		{http.StatusBadRequest, false, false},
		{http.StatusForbidden, false, false},
		{http.StatusNotFound, false, false},
		{http.StatusInternalServerError, false, false},
		{http.StatusServiceUnavailable, false, false},
	}
	for _, c := range cases {
		m := fakeStore(t, reply(c.status, emptyList))
		for _, op := range objectCalls {
			wantOK := c.listOK
			if op.name == "delete" {
				wantOK = c.deleteOK
			}
			err := op.call(context.Background(), m)
			if (err == nil) != wantOK {
				t.Errorf("%s with HTTP %d: err = %v, want success %v", op.name, c.status, err, wantOK)
			}
		}
	}
}

func TestObjectCallErrorSnippet(t *testing.T) {
	full := strings.Repeat("a", 300)
	cases := []struct{ name, body, snippet string }{
		{"empty body", "", ""},
		{"short body", "<Error><Code>AccessDenied</Code></Error>", "<Error><Code>AccessDenied</Code></Error>"},
		{"exactly 300 bytes", full, full},
		{"301 bytes", full + "Z", full},
		{"long body", full + strings.Repeat("Z", 5000), full},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			m := fakeStore(t, reply(http.StatusForbidden, c.body))
			err := m.DeleteObject(context.Background(), "k")
			// Comparing the whole message proves nothing past the snippet leaks in.
			want := `storage: DELETE "k": HTTP 403: ` + c.snippet
			if err == nil || err.Error() != want {
				t.Fatalf("err = %v, want %q", err, want)
			}
		})
	}
}

func TestObjectCallRequests(t *testing.T) {
	cases := []struct {
		name         string
		call         func(context.Context, *Media) error
		method, path string
		query        map[string]string // "" means the parameter must be absent
	}{
		{"list first page", func(ctx context.Context, m *Media) error {
			_, _, err := m.ListObjects(ctx, "shops/", "")
			return err
		}, http.MethodGet, "/media", map[string]string{"list-type": "2", "prefix": "shops/", "continuation-token": "", "max-keys": ""}},
		{"ping", func(ctx context.Context, m *Media) error { return m.Ping(ctx) },
			http.MethodGet, "/media", map[string]string{"list-type": "2", "max-keys": "1", "prefix": ""}},
		{"delete", func(ctx context.Context, m *Media) error { return m.DeleteObject(ctx, shopKey) },
			http.MethodDelete, "/media/" + shopKey, map[string]string{"list-type": ""}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var got []*http.Request
			m := fakeStore(t, func(w http.ResponseWriter, r *http.Request) {
				got = append(got, r.Clone(context.Background()))
				_, _ = io.WriteString(w, `<ListBucketResult></ListBucketResult>`)
			})
			if err := c.call(context.Background(), m); err != nil {
				t.Fatal(err)
			}
			if len(got) != 1 {
				t.Fatalf("requests = %d, want 1", len(got))
			}
			r := got[0]
			if r.Method != c.method || r.URL.Path != c.path {
				t.Errorf("request = %s %s, want %s %s", r.Method, r.URL.Path, c.method, c.path)
			}
			q := r.URL.Query()
			for k, v := range c.query {
				if q.Get(k) != v || q.Has(k) != (v != "") {
					t.Errorf("query %s = %q (present %v), want %q", k, q.Get(k), q.Has(k), v)
				}
			}
			if q.Get("X-Amz-Signature") == "" {
				t.Error("request is not signed")
			}
		})
	}
}

func TestListObjectsPagination(t *testing.T) {
	const token = "next+page/2= &x" // must survive query encoding
	at := time.Date(2026, 11, 5, 10, 0, 0, 0, time.UTC)
	pages := map[string]string{
		"": `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>next+page/2= &amp;x</NextContinuationToken>` +
			`<Contents><Key>` + shopKey + `</Key><LastModified>2026-11-05T10:00:00.000Z</LastModified></Contents></ListBucketResult>`,
		// A token on the last page is ignored: IsTruncated decides.
		token: `<ListBucketResult><IsTruncated>false</IsTruncated><NextContinuationToken>ignored</NextContinuationToken>` +
			`<Contents><Key>` + coffeeKey + `</Key><LastModified>2026-11-05T10:00:00Z</LastModified></Contents></ListBucketResult>`,
	}
	var sent []string
	m := fakeStore(t, func(w http.ResponseWriter, r *http.Request) {
		tok := r.URL.Query().Get("continuation-token")
		sent = append(sent, tok)
		page, ok := pages[tok]
		if !ok || r.URL.Query().Get("prefix") != "p/" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_, _ = io.WriteString(w, page)
	})

	steps := []struct{ send, wantKey, wantNext string }{
		{"", shopKey, token},
		{token, coffeeKey, ""},
	}
	next := ""
	for i, s := range steps {
		if next != s.send {
			t.Fatalf("page %d: token = %q, want %q", i, next, s.send)
		}
		objs, n, err := m.ListObjects(context.Background(), "p/", next)
		if err != nil {
			t.Fatalf("page %d: %v", i, err)
		}
		if len(objs) != 1 || objs[0].Key != s.wantKey || !objs[0].LastModified.Equal(at) || n != s.wantNext {
			t.Fatalf("page %d = %+v, next %q", i, objs, n)
		}
		next = n
	}
	if len(sent) != 2 || sent[0] != "" || sent[1] != token {
		t.Fatalf("tokens received = %q", sent)
	}
}

func TestListObjectsBadResponse(t *testing.T) {
	cases := []struct{ name, body string }{
		{"not xml", "<html>oops</html"},
		{"empty body", ""},
		{"truncated without token", `<ListBucketResult><IsTruncated>true</IsTruncated></ListBucketResult>`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			m := fakeStore(t, reply(http.StatusOK, c.body))
			objs, next, err := m.ListObjects(context.Background(), "", "")
			if err == nil || objs != nil || next != "" {
				t.Fatalf("got %+v, %q, %v; want only an error", objs, next, err)
			}
		})
	}
}

func TestObjectCallShortBody(t *testing.T) {
	// The connection drops before the promised length arrives.
	m := fakeStore(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", "100")
		_, _ = io.WriteString(w, "short")
	})
	for _, op := range objectCalls {
		if err := op.call(context.Background(), m); !errors.Is(err, io.ErrUnexpectedEOF) {
			t.Errorf("%s: err = %v, want unexpected EOF", op.name, err)
		}
	}
}

func TestObjectCallContext(t *testing.T) {
	cases := []struct {
		name     string
		inFlight bool // cancel once the store has the request, not before the call
		want     error
	}{
		{"cancelled before the call", false, context.Canceled},
		{"cancelled in flight", true, context.Canceled},
	}
	for _, c := range cases {
		for _, op := range objectCalls {
			t.Run(c.name+"/"+op.name, func(t *testing.T) {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				release := make(chan struct{})
				m := fakeStore(t, func(http.ResponseWriter, *http.Request) {
					cancel()
					<-release
				})
				// Runs before the server's Close, which waits for handlers.
				t.Cleanup(func() { close(release) })
				if !c.inFlight {
					cancel()
				}
				if err := op.call(ctx, m); !errors.Is(err, c.want) {
					t.Fatalf("err = %v, want %v", err, c.want)
				}
			})
		}
	}
}

func TestObjectCallUnreachableStore(t *testing.T) {
	m := fakeStore(t, reply(http.StatusOK, ""))
	srv := httptest.NewServer(http.NotFoundHandler())
	u, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	srv.Close()
	m.internal = u
	for _, op := range objectCalls {
		if err := op.call(context.Background(), m); err == nil || !strings.HasPrefix(err.Error(), "storage: ") {
			t.Errorf("%s: err = %v, want a storage error", op.name, err)
		}
	}
}

// A failed request must not put the presigned URL in the error, which is
// logged (#948).
func TestObjectCallErrorHidesSignature(t *testing.T) {
	hang := func(t *testing.T) *Media {
		release := make(chan struct{})
		m := fakeStore(t, func(http.ResponseWriter, *http.Request) { <-release })
		// Runs before the server's Close, which waits for handlers.
		t.Cleanup(func() { close(release) })
		return m
	}
	cases := []struct {
		name  string
		setup func(*testing.T) (context.Context, *Media)
		want  error // nil: any error
	}{
		{"canceled context", func(t *testing.T) (context.Context, *Media) {
			ctx, cancel := context.WithCancel(context.Background())
			cancel()
			return ctx, fakeStore(t, reply(http.StatusOK, ""))
		}, context.Canceled},
		{"context deadline", func(t *testing.T) (context.Context, *Media) {
			m := hang(t)
			ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
			t.Cleanup(cancel)
			return ctx, m
		}, context.DeadlineExceeded},
		{"client timeout", func(t *testing.T) (context.Context, *Media) {
			m := hang(t)
			old := httpClient
			httpClient = &http.Client{Timeout: 50 * time.Millisecond}
			t.Cleanup(func() { httpClient = old })
			return context.Background(), m
		}, context.DeadlineExceeded},
		{"refused connection", func(t *testing.T) (context.Context, *Media) {
			m := fakeStore(t, reply(http.StatusOK, ""))
			srv := httptest.NewServer(http.NotFoundHandler())
			u, err := url.Parse(srv.URL)
			if err != nil {
				t.Fatal(err)
			}
			srv.Close()
			m.internal = u
			return context.Background(), m
		}, nil},
	}
	for _, c := range cases {
		for _, op := range objectCalls {
			t.Run(c.name+"/"+op.name, func(t *testing.T) {
				ctx, m := c.setup(t)
				err := op.call(ctx, m)
				if err == nil {
					t.Fatal("err = nil, want a failure")
				}
				if c.want != nil && !errors.Is(err, c.want) {
					t.Errorf("err = %v, want %v", err, c.want)
				}
				for _, secret := range []string{"?", "X-Amz-Signature", "X-Amz-Credential"} {
					if strings.Contains(err.Error(), secret) {
						t.Errorf("error contains %q: %v", secret, err)
					}
				}
			})
		}
	}
}
