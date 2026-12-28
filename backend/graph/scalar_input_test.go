package graph

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// A TWD argument the scalar refuses is the client's mistake: BAD_USER_INPUT
// naming the argument, not an internal error that is logged and reported (#1016).
// Arguments are parsed before any resolver runs, so no store or viewer is needed.
func TestBadTWDArgumentIsBadInput(t *testing.T) {
	const lit = `mutation { acceptCartPrice(id: "00000000-0000-0000-0000-000000000000", expectedPriceTwd: %s) { subtotalTwd } }`
	const byVar = `mutation($p: TWD!) { acceptCartPrice(id: "00000000-0000-0000-0000-000000000000", expectedPriceTwd: $p) { subtotalTwd } }`
	cases := []struct {
		name string
		body string
	}{
		{"negative literal", jsonQuery(strings.Replace(lit, "%s", "-1", 1), nil)},
		{"too large literal", jsonQuery(strings.Replace(lit, "%s", "10000001", 1), nil)},
		{"fraction literal", jsonQuery(strings.Replace(lit, "%s", "1.5", 1), nil)},
		{"string literal", jsonQuery(strings.Replace(lit, "%s", `"abc"`, 1), nil)},
		{"negative variable", jsonQuery(byVar, map[string]any{"p": -1})},
		{"too large variable", jsonQuery(byVar, map[string]any{"p": 10000001})},
		{"fraction variable", jsonQuery(byVar, map[string]any{"p": 1.5})},
		{"string variable", jsonQuery(byVar, map[string]any{"p": "abc"})},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rep := &fakeReporter{}
			srv := NewServer(NewResolver(nil, nil, nil), false)
			present, recoverFn := Reporting(rep, func() {})
			srv.SetErrorPresenter(present)
			srv.SetRecoverFunc(recoverFn)

			req := httptest.NewRequest(http.MethodPost, "/graphql", strings.NewReader(tc.body))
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
			if len(body.Errors) == 0 {
				t.Fatalf("no errors in %s", rec.Body.String())
			}
			e := body.Errors[0]
			if e.Extensions["code"] != CodeBadInput || e.Extensions["field"] != "expectedPriceTwd" {
				t.Fatalf("error = %+v, want BAD_USER_INPUT on expectedPriceTwd", e)
			}
			if len(rep.events) != 0 {
				t.Errorf("reported %d events, want none", len(rep.events))
			}
		})
	}
}

func jsonQuery(q string, vars map[string]any) string {
	b, _ := json.Marshal(map[string]any{"query": q, "variables": vars})
	return string(b)
}
