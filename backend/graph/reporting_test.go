package graph

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/underthecea/monicacafe/backend/internal/errreport"
)

type fakeReporter struct{ events []errreport.Event }

func (f *fakeReporter) Report(e errreport.Event) { f.events = append(f.events, e) }

func (f *fakeReporter) Close(context.Context) {}

// A resolver panic is logged with its stack, path and request id, and
// reported once (#1005). A resolver without a store panics on a nil pointer.
func TestReportingResolverPanic(t *testing.T) {
	var logs bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(prev) })

	rep := &fakeReporter{}
	panics := 0
	srv := NewServer(NewResolver(nil, nil, nil), false)
	present, recoverFn := Reporting(rep, func() { panics++ })
	srv.SetErrorPresenter(present)
	srv.SetRecoverFunc(recoverFn)

	req := httptest.NewRequest(http.MethodPost, "/graphql", strings.NewReader(`{"query":"query Origins { originCountries { id } }","operationName":"Origins"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)

	var body struct {
		Errors []struct {
			Message    string         `json:"message"`
			Extensions map[string]any `json:"extensions"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("body %q: %v", rec.Body.String(), err)
	}
	if len(body.Errors) != 1 || body.Errors[0].Message != "internal server error" || body.Errors[0].Extensions["code"] != CodeInternal {
		t.Fatalf("errors = %+v, want one INTERNAL \"internal server error\"", body.Errors)
	}
	if panics != 1 {
		t.Fatalf("onPanic ran %d times, want 1", panics)
	}
	if len(rep.events) != 1 || rep.events[0].Kind != "panic" || rep.events[0].Stack == "" || rep.events[0].Operation != "Origins" {
		t.Fatalf("events = %+v, want one panic event with a stack and the operation", rep.events)
	}

	var line map[string]any
	for _, l := range strings.Split(strings.TrimSpace(logs.String()), "\n") {
		var m map[string]any
		if json.Unmarshal([]byte(l), &m) == nil && m["msg"] == "graphql resolver panic" {
			line = m
		}
	}
	if line == nil {
		t.Fatalf("no panic log line in %s", logs.String())
	}
	for _, k := range []string{"stack", "path", "request_id"} {
		if _, ok := line[k]; !ok {
			t.Errorf("panic log line has no %q: %v", k, line)
		}
	}
	if s, _ := line["stack"].(string); !strings.Contains(s, "goroutine") {
		t.Errorf("stack = %q, want a goroutine stack", s)
	}
	if p, _ := line["path"].(string); p != "originCountries" {
		t.Errorf("path = %q, want originCountries", p)
	}
}

func TestIsRecoveredPanic(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{"recovered", &apiError{code: CodeInternal, recovered: true}, true},
		{"plain internal", &apiError{code: CodeInternal}, false},
		{"other error", errNotFound("x"), false},
		{"nil", nil, false},
	}
	for _, tt := range tests {
		if got := IsRecoveredPanic(tt.err); got != tt.want {
			t.Errorf("%s: got %v, want %v", tt.name, got, tt.want)
		}
	}
}
