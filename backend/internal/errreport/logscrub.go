package errreport

import (
	"fmt"
	"io"
	"log/slog"
)

// ScrubAttr is a slog ReplaceAttr that runs Scrub over every string and error
// value, the message included (#747). Error reports were scrubbed already, but
// the process's own log lines carried raw panic text, stacks and driver errors,
// any of which can hold an email, a token or a database URL. Numbers, times,
// durations and booleans pass through untouched.
func ScrubAttr(_ []string, a slog.Attr) slog.Attr {
	switch a.Value.Kind() {
	case slog.KindString:
		if s := a.Value.String(); s != "" {
			if out := Scrub(s); out != s {
				a.Value = slog.StringValue(out)
			}
		}
	case slog.KindAny:
		switch v := a.Value.Any().(type) {
		case error:
			a.Value = slog.StringValue(Scrub(v.Error()))
		case fmt.Stringer:
			a.Value = slog.StringValue(Scrub(v.String()))
		case []byte:
			a.Value = slog.StringValue(Scrub(string(v)))
		}
	}
	return a
}

// NewLogger is the JSON logger the server and the worker write to stdout:
// every line goes through ScrubAttr.
func NewLogger(w io.Writer) *slog.Logger {
	return slog.New(slog.NewJSONHandler(w, &slog.HandlerOptions{ReplaceAttr: ScrubAttr}))
}
