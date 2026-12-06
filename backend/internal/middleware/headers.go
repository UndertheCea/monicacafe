package middleware

import "net/http"

// SecurityHeaders sets headers every API response should carry, before the
// handler runs (so error and panic responses get them too).
// X-Content-Type-Options: nosniff stops browsers from guessing a JSON or
// plain-text response is HTML or script.
func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

// NoStore marks every response under path as uncacheable (#695): GraphQL answers
// can carry a viewer's private data, and a GET query must not be stored by a
// shared cache. Set before the handler runs, so CORS preflights, rate-limit and
// error responses carry it too.
func NoStore(path string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == path {
				w.Header().Set("Cache-Control", "no-store")
			}
			next.ServeHTTP(w, r)
		})
	}
}
