// Package observability reports server failures to Sentry.
//
// Inert without SENTRY_DSN: every function only logs, so local runs and tests
// need nothing. Three things reach Sentry:
//
//   - a panic in a handler (Middleware), re-panicked so chi's Recoverer still
//     answers 500;
//   - any response of 500 or above (Middleware), grouped by route;
//   - a failure a caller names with Error, which also carries the error text.
//     This is the only witness of failures that do not turn into a 5xx: a
//     verification mail that was not sent, a billing refresh that failed.
//
// No tracing, no request bodies, no headers, no user: an event holds the
// method, the route pattern (never the path, which can hold a pass token), the
// status and the error text.
package observability

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/getsentry/sentry-go"
	"github.com/go-chi/chi/v5"
)

var enabled bool

// Init starts the SDK. It returns false, and does nothing, when dsn is empty.
func Init(dsn, environment string) bool {
	if dsn == "" {
		return false
	}
	if err := sentry.Init(sentry.ClientOptions{
		Dsn:              dsn,
		Environment:      environment,
		SendDefaultPII:   false,
		TracesSampleRate: 0,
	}); err != nil {
		log.Printf("sentry: not started: %v", err)
		return false
	}
	enabled = true
	return true
}

// Flush sends what is queued; call it before the process ends.
func Flush(timeout time.Duration) {
	if enabled {
		sentry.Flush(timeout)
	}
}

type stateKey struct{}

// state is one request's record: whether Error already reported it.
type state struct{ reported bool }

// Error writes "what: err" to the log and reports it. One what is one issue in
// Sentry, however the error text varies. Inside a request, pass its context so
// the same failure is not reported again by its 5xx response.
func Error(ctx context.Context, what string, err error) {
	log.Printf("%s: %v", what, err)
	if !enabled || err == nil {
		return
	}
	if st, ok := ctx.Value(stateKey{}).(*state); ok {
		st.reported = true
	}
	hub := sentry.GetHubFromContext(ctx)
	if hub == nil {
		hub = sentry.CurrentHub()
	}
	hub.WithScope(func(s *sentry.Scope) {
		s.SetLevel(sentry.LevelError)
		s.SetFingerprint([]string{"error", what})
		hub.CaptureException(fmt.Errorf("%s: %w", what, err))
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	if w.status == 0 {
		w.status = code
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(b)
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// Middleware reports panics and 5xx responses. Mount it after chi's Recoverer,
// so Recoverer stays outside and still answers a panic with 500.
func Middleware(next http.Handler) http.Handler {
	if !enabled {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hub := sentry.CurrentHub().Clone()
		st := &state{}
		ctx := context.WithValue(sentry.SetHubOnContext(r.Context(), hub), stateKey{}, st)
		r = r.WithContext(ctx)
		sw := &statusWriter{ResponseWriter: w}
		defer func() {
			route := routeOf(r)
			hub.Scope().SetTag("route", route)
			if rec := recover(); rec != nil {
				if rec != http.ErrAbortHandler {
					hub.RecoverWithContext(ctx, rec)
				}
				panic(rec)
			}
			// The health checks are the uptime monitor's business: an outage
			// would otherwise be one event a minute.
			if sw.status < 500 || st.reported || strings.HasPrefix(r.URL.Path, "/health") {
				return
			}
			hub.WithScope(func(s *sentry.Scope) {
				s.SetLevel(sentry.LevelError)
				s.SetTag("status", strconv.Itoa(sw.status))
				s.SetFingerprint([]string{"status", route, strconv.Itoa(sw.status)})
				hub.CaptureMessage(fmt.Sprintf("%s answered %d", route, sw.status))
			})
		}()
		next.ServeHTTP(sw, r)
	})
}

// routeOf is "GET /api/v1/resolve/{token}": the pattern, never the path.
func routeOf(r *http.Request) string {
	pattern := ""
	if rc := chi.RouteContext(r.Context()); rc != nil {
		pattern = rc.RoutePattern()
	}
	if pattern == "" {
		pattern = "(no route)"
	}
	return r.Method + " " + pattern
}
