package graph

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/99designs/gqlgen/graphql"
	"github.com/vektah/gqlparser/v2/gqlerror"
)

// A request the client abandoned is CLIENT_CLOSED_REQUEST (not logged as an
// error, not reported, not a server_error); everything else that isn't an
// apiError stays INTERNAL_SERVER_ERROR (#708).
func TestErrorPresenterClientClosed(t *testing.T) {
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	expired, cancel2 := context.WithTimeout(context.Background(), 0)
	defer cancel2()
	<-expired.Done()

	// pgx wraps the context's error; mimic that.
	wrappedCancel := fmt.Errorf("timeout: %w", context.Canceled)
	tests := []struct {
		name string
		ctx  context.Context
		err  error
		want string
	}{
		{"client went away mid-query", cancelled, wrappedCancel, CodeClientClosed},
		{"bare context.Canceled", cancelled, context.Canceled, CodeClientClosed},
		{"other error after the client left", cancelled, errors.New("conn busy"), CodeInternal},
		{"server-side cancel on a live request", context.Background(), wrappedCancel, CodeInternal},
		{"deadline exceeded", expired, fmt.Errorf("query: %w", context.DeadlineExceeded), CodeInternal},
		{"plain internal error", context.Background(), errors.New("boom"), CodeInternal},
		{"apiError on a cancelled request keeps its code", cancelled, errNotFound("coffee"), CodeNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ErrorPresenter(tt.ctx, tt.err)
			if got.Extensions["code"] != tt.want {
				t.Fatalf("code = %v, want %s", got.Extensions["code"], tt.want)
			}
			if tt.want == CodeClientClosed && got.Message != "request cancelled" {
				t.Fatalf("message = %q", got.Message)
			}
		})
	}
}

func TestOperationStatusClientClosed(t *testing.T) {
	// operationStatus reads the errors from the response when the context has none.
	ctx := graphql.WithResponseContext(context.Background(), ErrorPresenter, RecoverFunc)
	resp := responseWithCodes(CodeClientClosed)
	if got := operationStatus(ctx, resp); got != OpStatusClientError {
		t.Fatalf("status = %s, want %s", got, OpStatusClientError)
	}
	if got := operationStatus(ctx, responseWithCodes(CodeClientClosed, CodeInternal)); got != OpStatusServerError {
		t.Fatalf("status = %s, want %s", got, OpStatusServerError)
	}
}

func responseWithCodes(codes ...string) *graphql.Response {
	resp := &graphql.Response{}
	for _, c := range codes {
		resp.Errors = append(resp.Errors, &gqlerror.Error{Message: c, Extensions: map[string]any{"code": c}})
	}
	return resp
}
