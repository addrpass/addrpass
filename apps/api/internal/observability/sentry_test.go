package observability

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/getsentry/sentry-go"
	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
)

// capture collects events instead of sending them.
type capture struct {
	mu     sync.Mutex
	events []*sentry.Event
}

func (c *capture) Configure(sentry.ClientOptions)        {}
func (c *capture) Flush(time.Duration) bool              { return true }
func (c *capture) FlushWithContext(context.Context) bool { return true }
func (c *capture) Close()                                {}
func (c *capture) SendEvent(e *sentry.Event) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.events = append(c.events, e)
}

func (c *capture) texts() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []string
	for _, e := range c.events {
		t := e.Message
		for _, x := range e.Exception {
			t += x.Value
		}
		out = append(out, t+" ["+e.Tags["route"]+"]")
	}
	return out
}

func server(t *testing.T) (*capture, http.Handler) {
	t.Helper()
	c := &capture{}
	if err := sentry.Init(sentry.ClientOptions{Dsn: "https://public@example.invalid/1", Transport: c}); err != nil {
		t.Fatal(err)
	}
	enabled = true
	t.Cleanup(func() { enabled = false })

	r := chi.NewRouter()
	r.Use(chimw.Recoverer)
	r.Use(Middleware)
	r.Get("/health/deep", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(503) })
	r.Get("/resolve/{token}", func(w http.ResponseWriter, r *http.Request) {
		switch chi.URLParam(r, "token") {
		case "ok":
			w.Write([]byte("fine"))
		case "missing":
			w.WriteHeader(404)
		case "named":
			Error(r.Context(), "resolve", errors.New("database is gone"))
			w.WriteHeader(500)
		case "panic":
			panic("boom")
		default:
			w.WriteHeader(500)
		}
	})
	return c, r
}

func get(h http.Handler, path string) int {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
	return rec.Code
}

func TestOnlyServerFailuresAreReported(t *testing.T) {
	c, h := server(t)
	get(h, "/resolve/ok")
	get(h, "/resolve/missing")
	get(h, "/health/deep")
	if got := c.texts(); len(got) != 0 {
		t.Fatalf("nothing should be reported, got %v", got)
	}
}

func TestA5xxIsReportedByRouteNotPath(t *testing.T) {
	c, h := server(t)
	get(h, "/resolve/secret-pass-token")
	got := c.texts()
	if len(got) != 1 || !strings.Contains(got[0], "GET /resolve/{token} answered 500") {
		t.Fatalf("got %v", got)
	}
	if strings.Contains(strings.Join(got, " "), "secret-pass-token") {
		t.Fatalf("the path leaked: %v", got)
	}
	if req := c.events[0].Request; req != nil && strings.Contains(req.URL, "secret-pass-token") {
		t.Fatalf("the path leaked in the request: %v", req.URL)
	}
}

func TestANamedErrorIsReportedOnce(t *testing.T) {
	c, h := server(t)
	get(h, "/resolve/named")
	got := c.texts()
	if len(got) != 1 || !strings.Contains(got[0], "resolve: database is gone") {
		t.Fatalf("got %v", got)
	}
}

func TestAPanicIsReportedAndStillAnswered(t *testing.T) {
	c, h := server(t)
	if code := get(h, "/resolve/panic"); code != 500 {
		t.Fatalf("status %d", code)
	}
	got := c.texts()
	if len(got) != 1 || !strings.Contains(got[0], "boom") {
		t.Fatalf("got %v", got)
	}
}

func TestOffWithoutADSN(t *testing.T) {
	if Init("", "test") {
		t.Fatal("started without a DSN")
	}
	Error(context.Background(), "anything", errors.New("only logged"))
}
