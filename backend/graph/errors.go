package graph

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"runtime/debug"
	"strings"
	"time"

	"github.com/99designs/gqlgen/graphql"
	"github.com/99designs/gqlgen/graphql/errcode"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/vektah/gqlparser/v2/ast"
	"github.com/vektah/gqlparser/v2/gqlerror"

	"github.com/underthecea/monicacafe/backend/internal/platform/money"
)

// Error codes exposed to clients in the `extensions.code` field.
const (
	CodeUnauthenticated = "UNAUTHENTICATED"
	CodeForbidden       = "FORBIDDEN"
	CodeNotFound        = "NOT_FOUND"
	CodeBadInput        = "BAD_USER_INPUT"
	CodeConflict        = "CONFLICT"
	CodeRateLimited     = "RATE_LIMITED"
	// CodeLimitReached: a fixed cap was hit, e.g. coffees per shop (#213).
	CodeLimitReached = "LIMIT_REACHED"
	// CodeUploadQuota: the shop's daily image upload budget is used up (#217).
	CodeUploadQuota = "UPLOAD_QUOTA"
	// CodeQueryTooComplex: the operation was refused before running because
	// it nests too deeply or would cost too much (graph/server.go).
	CodeQueryTooComplex = "QUERY_TOO_COMPLEX"
	// CodeContactInfo: new comment or description text carries a phone
	// number, email, link or LINE / IG / FB ID (#225); field names the input.
	CodeContactInfo = "CONTACT_INFO_NOT_ALLOWED"
	// CodeStockChanged: a stock edit carried the stock the seller last saw
	// (expectedStock) and an order changed it meanwhile (#277).
	CodeStockChanged = "STOCK_CHANGED"
	// CodeShopSuspended: the shop is suspended, so its owner can't change it (#282).
	CodeShopSuspended = "SHOP_SUSPENDED"
	// CodeTakenDown: an admin took the coffee down; the seller can't publish,
	// duplicate or delete it until an admin restores it (#282).
	CodeTakenDown = "TAKEN_DOWN"
	// CodeOwnShop: a seller tried to put their own shop's coffee in their
	// cart (owner's default 3a on #292; #291).
	CodeOwnShop = "OWN_SHOP"
	// CodeClientClosed: the client went away (closed the tab, aborted the
	// fetch) while the request ran, so its context was cancelled (#708). Nobody
	// reads the response; the code keeps it out of the error log, the error
	// reporter and the server_error metric.
	CodeClientClosed = "CLIENT_CLOSED_REQUEST"
	CodeInternal     = "INTERNAL_SERVER_ERROR"
)

// apiError is a client-safe error with a machine-readable code.
type apiError struct {
	code    string
	message string
	field   string
	// retryAfter (whole seconds) is set on RATE_LIMITED errors.
	retryAfter int
	// available is the number of bags a cart line can still take, set when
	// a cart write asks for more than that (#291).
	available *int
	// recovered marks the error RecoverFunc returns for a resolver panic:
	// the panic was already reported, so the presenter doesn't report the
	// same failure again as an internal error (#1005).
	recovered bool
}

// errNotEnough: the cart asked for more bags than it can take; available is
// what it still can (0 = none).
func errNotEnough(available int) error {
	available = max(available, 0)
	return &apiError{code: CodeBadInput, field: "quantity", available: &available,
		message: fmt.Sprintf("only %d more of this option can go in the cart", available)}
}

func errOwnShop() error {
	return &apiError{code: CodeOwnShop, message: "you can't buy from your own shop"}
}

func (e *apiError) Error() string { return e.message }

func errLimitReached(field, msg string) error {
	return &apiError{code: CodeLimitReached, message: msg, field: field}
}

func errStockChanged() error {
	return &apiError{code: CodeStockChanged, message: "stock changed since it was loaded; reload and try again", field: "stock"}
}

func errShopSuspended() error {
	return &apiError{code: CodeShopSuspended, message: "this shop is suspended; contact the platform"}
}

func errTakenDown() error {
	return &apiError{code: CodeTakenDown, message: "this coffee was taken down by an admin; contact the platform"}
}

func errUploadQuota() error {
	return &apiError{code: CodeUploadQuota, message: "daily image upload budget reached, try again tomorrow", field: "byteSize"}
}

func errUnauthenticated() error {
	return &apiError{code: CodeUnauthenticated, message: "authentication required"}
}

func errForbidden(msg string) error { return &apiError{code: CodeForbidden, message: msg} }

// errForbiddenField is a refusal about one fact of the viewer's account, so
// the client can say which (deleteAccount: "role" for an admin, "shop" for a
// shop owner, #1100).
func errForbiddenField(field, msg string) error {
	return &apiError{code: CodeForbidden, message: msg, field: field}
}

// errTargetIsAdmin refuses suspending an admin account. Field "role" tells the
// admin screen it is about the target, not the viewer, so it doesn't say "log
// in again as an admin" (#804).
func errTargetIsAdmin() error {
	return &apiError{code: CodeForbidden, message: "revoke the admin role first (cmd/admin)", field: "role"}
}

func errNotFound(what string) error {
	return &apiError{code: CodeNotFound, message: what + " not found"}
}

func errBadInput(field, msg string) error {
	return &apiError{code: CodeBadInput, message: msg, field: field}
}

func errConflict(field, msg string) error {
	return &apiError{code: CodeConflict, message: msg, field: field}
}

// errRateLimited tells the client to back off for retry (rounded up to a
// whole second).
func errRateLimited(retry time.Duration) error {
	secs := int((retry + time.Second - 1) / time.Second)
	return &apiError{code: CodeRateLimited, message: "too many attempts, try again later", retryAfter: max(secs, 1)}
}

// ErrorPresenter converts resolver errors into GraphQL errors. apiErrors are
// passed through with their code; anything else is logged and replaced with a
// generic message so internal details never leak to clients.
func ErrorPresenter(ctx context.Context, err error) *gqlerror.Error {
	var ae *apiError
	if errors.As(err, &ae) {
		gqlErr := gqlerror.WrapPath(graphql.GetPath(ctx), ae)
		gqlErr.Message = ae.message
		gqlErr.Extensions = map[string]any{"code": ae.code}
		if ae.field != "" {
			gqlErr.Extensions["field"] = ae.field
		}
		if ae.retryAfter > 0 {
			gqlErr.Extensions["retryAfter"] = ae.retryAfter
		}
		if ae.available != nil {
			gqlErr.Extensions["available"] = *ae.available
		}
		return gqlErr
	}
	var gqlErr *gqlerror.Error
	if errors.As(err, &gqlErr) {
		// Parser / validation errors produced by gqlgen itself.
		if gqlErr.Err == nil {
			if isTokenLimitError(gqlErr) {
				return errQueryTooComplex(fmt.Sprintf("query document has more than %d tokens", ParserTokenLimit))
			}
			return gqlErr
		}
		// A gqlerror wrapping one of our errors (e.g. from a field resolver).
		if errors.As(gqlErr.Err, &ae) {
			return ErrorPresenter(ctx, gqlErr.Err)
		}
		// An argument the TWD scalar refused (#1016): gqlgen parses arguments
		// before the resolver runs, so this is the caller's input, named by the
		// last element of the error's path (the argument).
		var me *money.InputError
		if errors.As(gqlErr.Err, &me) {
			out := gqlerror.WrapPath(gqlErr.Path, me)
			out.Message = me.Error()
			out.Extensions = map[string]any{"code": CodeBadInput}
			if n := len(gqlErr.Path); n > 0 {
				if name, ok := gqlErr.Path[n-1].(ast.PathName); ok {
					out.Extensions["field"] = string(name)
				}
			}
			return out
		}
		if gqlErr.Extensions != nil && gqlErr.Extensions["code"] != nil {
			return gqlErr
		}
	}
	if clientGone(ctx, err) {
		slog.InfoContext(ctx, "graphql request cancelled by the client", "path", graphql.GetPath(ctx).String(), "err", err)
		out := gqlerror.WrapPath(graphql.GetPath(ctx), err)
		out.Message = "request cancelled"
		out.Extensions = map[string]any{"code": CodeClientClosed}
		return out
	}
	slog.ErrorContext(ctx, "graphql resolver error", "path", graphql.GetPath(ctx).String(), "err", err)
	out := gqlerror.WrapPath(graphql.GetPath(ctx), err)
	out.Message = "internal server error"
	out.Extensions = map[string]any{"code": CodeInternal}
	return out
}

// clientGone reports an error caused by the client abandoning the request:
// the request's own context was cancelled and the error says so. A deadline
// (context.DeadlineExceeded, statement timeouts) stays an internal error, and
// so does a cancellation the server made itself while the request was live.
func clientGone(ctx context.Context, err error) bool {
	return errors.Is(err, context.Canceled) && errors.Is(ctx.Err(), context.Canceled)
}

// isTokenLimitError reports the parser's "exceeded token limit" error, which
// gqlgen (from v0.17.7x on) returns as GRAPHQL_PARSE_FAILED. Clients get the
// same QUERY_TOO_COMPLEX as for any other oversized query (#207).
func isTokenLimitError(e *gqlerror.Error) bool {
	return e.Extensions["code"] == errcode.ParseFailed && strings.HasPrefix(e.Message, "exceeded token limit")
}

// RecoverFunc converts resolver panics into internal errors. The log line
// carries the stack, the field path and the request id, so a panic can be
// found without an error reporter (#1005).
func RecoverFunc(ctx context.Context, p any) error {
	slog.ErrorContext(ctx, "graphql resolver panic", "panic", p, "path", graphql.GetPath(ctx).String(),
		"request_id", chimiddleware.GetReqID(ctx), "stack", string(debug.Stack()))
	return &apiError{code: CodeInternal, message: "internal server error", recovered: true}
}

// IsRecoveredPanic reports whether err is the error RecoverFunc returned for
// a resolver panic (possibly wrapped by gqlgen).
func IsRecoveredPanic(err error) bool {
	var ae *apiError
	return errors.As(err, &ae) && ae.recovered
}
