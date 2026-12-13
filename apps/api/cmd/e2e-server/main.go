// Command e2e-server runs the API for the end-to-end suite in /e2e.
//
// It serves the same router as cmd/server, plus what a test needs to watch
// and steer the system from outside:
//
//   - the database is created from scratch on every start, so each run begins
//     with a fresh install and applies every migration in order;
//   - email is captured instead of sent, and read at GET /__e2e/mail;
//   - webhooks may be delivered to a listener on this machine;
//   - the per-address rate limits start switched off and are switched on, with
//     fresh counters, by POST /__e2e/limits for the tests that are about them;
//   - GET /__e2e/stored reports where a piece of text can be read in the
//     database, so a test can check what a stolen copy would reveal;
//   - payments go to a stand-in Stripe under /__e2e/stripe/ (internal/stripetest):
//     nothing is charged and Stripe is never called;
//   - POST /__e2e/plan puts an account on a plan, which outside a test only
//     a payment does.
//
// The production image never contains this binary: the Dockerfile builds
// ./cmd/server only. It refuses to start unless APP_ENV=development and the
// database name ends in "_e2e", because it drops that database. It listens on
// this machine's loopback addresses only.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/signal"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/config"
	"github.com/addrpass/addrpass/apps/api/internal/database"
	"github.com/addrpass/addrpass/apps/api/internal/mailer"
	"github.com/addrpass/addrpass/apps/api/internal/router"
	"github.com/addrpass/addrpass/apps/api/internal/service"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
	"github.com/addrpass/addrpass/apps/api/internal/stripetest"
)

const databaseSuffix = "_e2e"

func main() {
	if strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV"))) != config.EnvDevelopment {
		log.Fatal("Refusing to start: e2e-server only runs with APP_ENV=development")
	}
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Refusing to start: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	if err := recreateDatabase(ctx, cfg.DatabaseURL); err != nil {
		log.Fatalf("Refusing to start: %v", err)
	}
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
	defer pool.Close()
	if err := database.RunMigrations(ctx, pool, migrationsDir()); err != nil {
		log.Fatalf("Failed to run migrations: %v", err)
	}

	s := &server{cfg: cfg, pool: pool, mail: &outbox{}}

	// Payments go to a stand-in Stripe inside this process. Its payment and
	// portal pages are what a browser is sent to; its events are signed and
	// handed to the API's webhook route like Stripe's.
	stripe := stripetest.New()
	stripe.PublicURL = "http://localhost:" + cfg.Port + "/__e2e/stripe"
	stripe.Deliver = func(payload []byte, signature string) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/stripe/webhook", bytes.NewReader(payload))
		req.Header.Set(stripeapi.SignatureHeader, signature)
		rec := httptest.NewRecorder()
		(*s.api.Load()).ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			log.Printf("stand-in Stripe: webhook answered %d: %s", rec.Code, rec.Body.String())
		}
	}
	cfg.Stripe = config.StripeConfig{SecretKey: stripetest.Key, WebhookSecret: stripetest.WebhookSecret, APIBase: stripe.PublicURL, AutomaticTax: true}
	s.setLimits(false)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /__e2e/mail", s.mail.list)
	mux.HandleFunc("POST /__e2e/limits", s.limits)
	mux.HandleFunc("GET /__e2e/stored", s.stored)
	mux.HandleFunc("POST /__e2e/plan", s.plan)
	mux.Handle("/__e2e/stripe/", http.StripPrefix("/__e2e/stripe", stripe))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		(*s.api.Load()).ServeHTTP(w, r)
	})

	srv := &http.Server{
		Handler:      mux,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  60 * time.Second,
	}
	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
		<-sigCh
		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer shutdownCancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	// Loopback only: the routes under /__e2e/ read mail and set plans, and
	// nothing outside this machine has a reason to reach them.
	listeners := loopbackListeners(cfg.Port)
	if len(listeners) == 0 {
		log.Fatalf("Refusing to start: port %s is not free on this machine", cfg.Port)
	}
	failed := make(chan error, len(listeners))
	for _, l := range listeners {
		go func() { failed <- srv.Serve(l) }()
	}
	log.Printf("AddrPass e2e API running on localhost:%s (rate limits off, mail captured)", cfg.Port)
	if err := <-failed; err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("Server failed: %v", err)
	}
}

// loopbackListeners opens the port on the IPv4 and the IPv6 loopback address,
// so "localhost" reaches the server whichever of the two a client tries. A
// machine without one of them serves on the other.
func loopbackListeners(port string) []net.Listener {
	var open []net.Listener
	for _, host := range []string{"127.0.0.1", "::1"} {
		l, err := net.Listen("tcp", net.JoinHostPort(host, port))
		if err != nil {
			log.Printf("not listening on %s: %v", net.JoinHostPort(host, port), err)
			continue
		}
		open = append(open, l)
	}
	return open
}

type server struct {
	cfg  *config.Config
	pool *pgxpool.Pool
	mail *outbox
	api  atomic.Pointer[http.Handler]
}

// setLimits rebuilds the router with the rate limits on or off. A rebuild
// starts every limiter from zero, so a test that switches them on is not
// affected by the requests made before it.
func (s *server) setLimits(on bool) {
	app := router.New(s.cfg, s.pool, router.Options{
		DisableRateLimit:  !on,
		DisableRequestLog: os.Getenv("E2E_REQUEST_LOG") == "",
		Mailer:            s.mail,
		Webhooks:          &service.WebhookOptions{AllowInsecureHTTP: true, AllowPrivateNetworks: true},
	})
	s.api.Store(&app.Handler)
}

// limits switches the rate limits: {"enabled": true} or {"enabled": false}.
func (s *server) limits(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
		return
	}
	s.setLimits(body.Enabled)
	writeJSON(w, map[string]bool{"enabled": body.Enabled})
}

// plan puts an account on a plan: {"email": "...", "plan": "business"}.
func (s *server) plan(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email string `json:"email"`
		Plan  string `json:"plan"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
		return
	}
	var userID string
	if err := s.pool.QueryRow(r.Context(), `SELECT id FROM users WHERE email = $1`, strings.ToLower(body.Email)).Scan(&userID); err != nil {
		http.Error(w, `{"error":"no account with that email"}`, http.StatusNotFound)
		return
	}
	if err := service.NewBillingService(s.pool).UpdatePlan(r.Context(), userID, body.Plan); err != nil {
		http.Error(w, `{"error":"unknown plan"}`, http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]string{"plan": body.Plan})
}

// stored answers GET /__e2e/stored?text=... with every column of the database,
// as "table.column", that holds the text in readable form.
func (s *server) stored(w http.ResponseWriter, r *http.Request) {
	text := r.URL.Query().Get("text")
	if len(text) < 4 {
		http.Error(w, `{"error":"text must be at least 4 characters"}`, http.StatusBadRequest)
		return
	}
	ctx := r.Context()
	rows, err := s.pool.Query(ctx, `
		SELECT table_name, column_name, data_type
		FROM information_schema.columns
		WHERE table_schema = 'public'
		ORDER BY table_name, column_name`)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	type column struct{ table, name, dataType string }
	var columns []column
	for rows.Next() {
		var c column
		if err := rows.Scan(&c.table, &c.name, &c.dataType); err != nil {
			rows.Close()
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		columns = append(columns, c)
	}
	rows.Close()

	found := []string{}
	for _, c := range columns {
		table, name := pgx.Identifier{c.table}.Sanitize(), pgx.Identifier{c.name}.Sanitize()
		query := "SELECT count(*) FROM " + table + " WHERE position(lower($1) in lower(" + name + "::text)) > 0"
		if c.dataType == "bytea" {
			query = "SELECT count(*) FROM " + table + " WHERE position(convert_to($1, 'UTF8') in " + name + ") > 0"
		}
		var n int
		if err := s.pool.QueryRow(ctx, query, text).Scan(&n); err != nil {
			http.Error(w, c.table+"."+c.name+": "+err.Error(), http.StatusInternalServerError)
			return
		}
		if n > 0 {
			found = append(found, c.table+"."+c.name)
		}
	}
	writeJSON(w, found)
}

// outbox keeps every message the API would have sent.
type outbox struct {
	mu    sync.Mutex
	mails []sentMail
}

type sentMail struct {
	To      string    `json:"to"`
	Subject string    `json:"subject"`
	Text    string    `json:"text"`
	SentAt  time.Time `json:"sent_at"`
}

func (o *outbox) Send(_ context.Context, m mailer.Message) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.mails = append(o.mails, sentMail{To: strings.ToLower(m.To), Subject: m.Subject, Text: m.Text, SentAt: time.Now()})
	return nil
}

// list answers GET /__e2e/mail?to=address with that address's messages, oldest first.
func (o *outbox) list(w http.ResponseWriter, r *http.Request) {
	to := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("to")))
	o.mu.Lock()
	out := []sentMail{}
	for _, m := range o.mails {
		if to == "" || m.To == to {
			out = append(out, m)
		}
	}
	o.mu.Unlock()
	writeJSON(w, out)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

var databaseName = regexp.MustCompile(`^[a-z0-9_]+$`)

// recreateDatabase drops and creates the database named in the URL. The name
// must end in "_e2e": nothing else is ever dropped.
func recreateDatabase(ctx context.Context, databaseURL string) error {
	u, err := url.Parse(databaseURL)
	if err != nil {
		return fmt.Errorf("invalid DATABASE_URL: %w", err)
	}
	name := strings.TrimPrefix(u.Path, "/")
	if !databaseName.MatchString(name) || !strings.HasSuffix(name, databaseSuffix) {
		return fmt.Errorf("database %q: e2e-server drops its database on start and only accepts a name ending in %q", name, databaseSuffix)
	}

	admin := *u
	admin.Path = "/postgres"
	conn, err := pgx.Connect(ctx, admin.String())
	if err != nil {
		return fmt.Errorf("connect to the postgres database to create %q: %w", name, err)
	}
	defer conn.Close(ctx)

	id := pgx.Identifier{name}.Sanitize()
	if _, err := conn.Exec(ctx, "DROP DATABASE IF EXISTS "+id+" WITH (FORCE)"); err != nil {
		return fmt.Errorf("drop database %q: %w", name, err)
	}
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+id); err != nil {
		return fmt.Errorf("create database %q: %w", name, err)
	}
	return nil
}

func migrationsDir() string {
	for _, d := range []string{"migrations", "apps/api/migrations"} {
		if _, err := os.Stat(d); err == nil {
			return d
		}
	}
	return "migrations"
}
