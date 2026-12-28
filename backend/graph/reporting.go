package graph

import (
	"context"
	"fmt"
	"net/http"
	"runtime/debug"

	"github.com/99designs/gqlgen/graphql"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/vektah/gqlparser/v2/gqlerror"

	"github.com/underthecea/monicacafe/backend/internal/errreport"
)

// Reporting returns the error presenter and recover func the API server
// installs: internal errors and resolver panics go to rep (the client only
// ever sees "internal server error"), and onPanic (a metric) runs per panic.
// A panic is reported once, as kind "panic" with its stack; the INTERNAL
// error it turns into is not reported again (#1005).
func Reporting(rep errreport.Reporter, onPanic func()) (graphql.ErrorPresenterFunc, graphql.RecoverFunc) {
	present := func(ctx context.Context, err error) *gqlerror.Error {
		out := ErrorPresenter(ctx, err)
		if out != nil && out.Extensions["code"] == CodeInternal && !IsRecoveredPanic(err) {
			ev := errreport.Event{Kind: "internal_error", Message: err.Error(), Method: http.MethodPost, Path: "/graphql",
				RequestID: chimiddleware.GetReqID(ctx)}
			if graphql.HasOperationContext(ctx) {
				ev.Operation = graphql.GetOperationContext(ctx).OperationName
			}
			rep.Report(ev)
		}
		return out
	}
	recoverFn := func(ctx context.Context, p any) error {
		if onPanic != nil {
			onPanic()
		}
		ev := errreport.Event{Kind: "panic", Message: panicText(p), Stack: string(debug.Stack()),
			Method: http.MethodPost, Path: "/graphql", RequestID: chimiddleware.GetReqID(ctx)}
		if graphql.HasOperationContext(ctx) {
			ev.Operation = graphql.GetOperationContext(ctx).OperationName
		}
		rep.Report(ev)
		return RecoverFunc(ctx, p)
	}
	return present, recoverFn
}

func panicText(v any) string {
	switch p := v.(type) {
	case error:
		return p.Error()
	case string:
		return p
	default:
		return fmt.Sprint(p)
	}
}
