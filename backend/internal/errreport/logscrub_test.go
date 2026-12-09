package errreport

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

type stringer struct{ s string }

func (s stringer) String() string { return s.s }

func TestNewLoggerScrubs(t *testing.T) {
	cases := []struct {
		name  string
		msg   string
		args  []any
		key   string
		gone  []string // must not appear anywhere in the line
		keeps string   // must appear as the value of key
	}{
		{name: "email in an error", msg: "graphql resolver error",
			args: []any{"err", fmt.Errorf("insert user: duplicate key (email)=(ann@example.com)")},
			key:  "err", gone: []string{"ann@example.com"}},
		{name: "password in a panic", msg: "panic recovered",
			args: []any{"panic", "bad input password=hunter22 here"},
			key:  "panic", gone: []string{"hunter22"}},
		{name: "dsn in a wrapped error", msg: "db",
			args: []any{"err", fmt.Errorf("connect: %w", errors.New("dial postgres://moni:s3cret@db:5432/moni failed"))},
			key:  "err", gone: []string{"s3cret", "moni:s3cret"}},
		{name: "jwt in a stringer", msg: "x",
			args: []any{"tok", stringer{"Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcdefSIG"}},
			key:  "tok", gone: []string{"eyJhbGciOiJIUzI1NiJ9"}},
		{name: "email in the message", msg: "login failed for bob@example.com",
			key: "msg", gone: []string{"bob@example.com"}},
		{name: "stack bytes", msg: "x",
			args: []any{"stack", []byte("goroutine 1 token: abc123secret")},
			key:  "stack", gone: []string{"abc123secret"}},
		{name: "request id and path kept", msg: "request",
			args: []any{"request_id", "3f9c2a1b7d8e4f60a1b2c3d4e5f60718", "path", "/graphql"},
			key:  "path", keeps: "/graphql"},
		{name: "uuid kept", msg: "rehash",
			args: []any{"user_id", "0b8f3c1e-6a2d-4c7b-9e1f-2a3b4c5d6e7f"},
			key:  "user_id", keeps: "0b8f3c1e-6a2d-4c7b-9e1f-2a3b4c5d6e7f"},
		{name: "numbers untouched", msg: "sweep",
			args: []any{"deleted", 3, "took", 2 * time.Second},
			key:  "deleted"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var buf bytes.Buffer
			NewLogger(&buf).Error(tc.msg, tc.args...)
			line := buf.String()
			for _, g := range tc.gone {
				if strings.Contains(line, g) {
					t.Errorf("%q left in %s", g, line)
				}
			}
			var rec map[string]any
			if err := json.Unmarshal(buf.Bytes(), &rec); err != nil {
				t.Fatalf("not JSON: %v: %s", err, line)
			}
			if _, ok := rec[tc.key]; !ok {
				t.Fatalf("key %q missing: %s", tc.key, line)
			}
			if tc.keeps != "" && rec[tc.key] != tc.keeps {
				t.Errorf("%s = %v, want %q", tc.key, rec[tc.key], tc.keeps)
			}
			if tc.key == "deleted" && rec["deleted"] != float64(3) {
				t.Errorf("deleted = %v, want 3", rec["deleted"])
			}
		})
	}
}
