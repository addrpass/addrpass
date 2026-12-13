package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/config"
	"github.com/addrpass/addrpass/apps/api/internal/database"
	"github.com/addrpass/addrpass/apps/api/internal/mailer"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/router"
	"github.com/addrpass/addrpass/apps/api/internal/service"
)

const testJWTSecret = "test-secret-key"
const testBaseURL = "http://localhost:8080"
const testWebOrigin = "https://addrpass.com"

type testEnv struct {
	pool   *pgxpool.Pool
	router http.Handler
	app    *router.App
	mail   *captureMailer
}

// testDatabaseURL returns the database the tests may wipe. Tests delete every
// row of every table, so anything that is not clearly a test database is refused.
func testDatabaseURL(t *testing.T) string {
	t.Helper()
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://addrpass@localhost:5432/addrpass_test?sslmode=disable"
	}
	u, err := url.Parse(dbURL)
	if err != nil {
		t.Fatalf("invalid TEST_DATABASE_URL: %v", err)
	}
	if name := strings.TrimPrefix(u.Path, "/"); !strings.HasSuffix(name, "_test") {
		t.Fatalf("refusing to run tests against database %q: tests wipe all tables, use a database whose name ends in _test", name)
	}
	return dbURL
}

func setupTestEnv(t *testing.T) *testEnv {
	return setupTestEnvWith(t, router.Options{})
}

func setupTestEnvWith(t *testing.T, opts router.Options) *testEnv {
	return setupTestEnvCfg(t, opts, nil)
}

// setupTestEnvCfg lets a test change the configuration before the API is built.
func setupTestEnvCfg(t *testing.T, opts router.Options, adjust func(*config.Config)) *testEnv {
	t.Helper()

	ctx := context.Background()
	pool, err := database.Connect(ctx, testDatabaseURL(t))
	if err != nil {
		t.Fatalf("Failed to connect to test database: %v", err)
	}
	if err := database.RunMigrations(ctx, pool, "../../migrations"); err != nil {
		t.Fatalf("Failed to run migrations: %v", err)
	}

	// Clean tables before each test
	for _, table := range []string{
		"authorization_codes", "oauth_apps", "labels", "delegations", "webhook_deliveries", "webhooks",
		"access_logs", "shares", "address_requests", "api_keys", "businesses", "addresses", "usage_records", "billing_events", "stripe_events", "email_codes", "users",
	} {
		if _, err := pool.Exec(ctx, "DELETE FROM "+table); err != nil {
			t.Fatalf("clean %s: %v", table, err)
		}
	}

	cfg := &config.Config{
		JWTSecret:   testJWTSecret,
		BaseURL:     testBaseURL,
		AddressKEK:  []byte("0123456789abcdef0123456789abcdef"),
		CORSOrigins: []string{testWebOrigin},
		WebURL:      testWebOrigin,
	}
	if adjust != nil {
		adjust(cfg)
	}
	opts.DisableRateLimit = true
	opts.DisableRequestLog = true
	outbox := &captureMailer{}
	opts.Mailer = outbox
	app := router.New(cfg, pool, opts)

	t.Cleanup(func() {
		app.Webhooks.Wait()
		pool.Close()
	})

	return &testEnv{pool: pool, router: app.Handler, app: app, mail: outbox}
}

func (e *testEnv) request(method, path string, body interface{}, token string) *httptest.ResponseRecorder {
	return e.requestH(method, path, body, token, nil)
}

func (e *testEnv) requestH(method, path string, body interface{}, token string, headers map[string]string) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	e.router.ServeHTTP(w, req)
	return w
}

func (e *testEnv) registerUser(t *testing.T, email, password, name string) (string, model.User) {
	t.Helper()
	w := e.request("POST", "/api/v1/auth/register", model.RegisterRequest{
		Email: email, Password: password, Name: name,
	}, "")
	if w.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", w.Code, w.Body.String())
	}
	var resp model.AuthResponse
	json.NewDecoder(w.Body).Decode(&resp)
	w = e.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: e.mail.lastCode(t, resp.User.Email)}, resp.Token)
	if w.Code != http.StatusOK {
		t.Fatalf("verify email failed: %d %s", w.Code, w.Body.String())
	}
	resp.User.EmailVerified = true
	return resp.Token, resp.User
}

// captureMailer keeps sent mail in memory.
type captureMailer struct {
	mu   sync.Mutex
	sent []mailer.Message
	fail bool
}

func (c *captureMailer) Send(_ context.Context, m mailer.Message) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.fail {
		return errors.New("mail is down")
	}
	c.sent = append(c.sent, m)
	return nil
}

func (c *captureMailer) count(to string) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	n := 0
	for _, m := range c.sent {
		if m.To == to {
			n++
		}
	}
	return n
}

var sixDigits = regexp.MustCompile(`\b\d{6}\b`)

// lastCode returns the code in the most recent mail to the address.
func (c *captureMailer) lastCode(t *testing.T, to string) string {
	t.Helper()
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := len(c.sent) - 1; i >= 0; i-- {
		if c.sent[i].To == to {
			if code := sixDigits.FindString(c.sent[i].Text); code != "" {
				return code
			}
		}
	}
	t.Fatalf("no code mailed to %s", to)
	return ""
}

// ─── Auth Tests ─────────────────────────────────────────────

func TestRegister(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{
		Email: "test@example.com", Password: "password123", Name: "Test",
	}, "")

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
	}

	var resp model.AuthResponse
	json.NewDecoder(w.Body).Decode(&resp)

	if resp.Token == "" {
		t.Fatal("expected token")
	}
	if resp.User.Email != "test@example.com" {
		t.Fatalf("expected email test@example.com, got %s", resp.User.Email)
	}
}

func TestRegisterDuplicateEmail(t *testing.T) {
	env := setupTestEnv(t)

	env.registerUser(t, "dup@example.com", "password123", "First")

	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{
		Email: "dup@example.com", Password: "password123", Name: "Second",
	}, "")

	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d", w.Code)
	}
}

func TestRegisterWeakPassword(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{
		Email: "weak@example.com", Password: "short", Name: "Weak",
	}, "")

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", w.Code)
	}
}

func TestLogin(t *testing.T) {
	env := setupTestEnv(t)
	env.registerUser(t, "login@example.com", "password123", "Login Test")

	w := env.request("POST", "/api/v1/auth/login", model.LoginRequest{
		Email: "login@example.com", Password: "password123",
	}, "")

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp model.AuthResponse
	json.NewDecoder(w.Body).Decode(&resp)
	if resp.Token == "" {
		t.Fatal("expected token")
	}
}

func TestLoginWrongPassword(t *testing.T) {
	env := setupTestEnv(t)
	env.registerUser(t, "wrong@example.com", "password123", "Wrong")

	w := env.request("POST", "/api/v1/auth/login", model.LoginRequest{
		Email: "wrong@example.com", Password: "wrongpassword",
	}, "")

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}
}

func TestMe(t *testing.T) {
	env := setupTestEnv(t)
	token, user := env.registerUser(t, "me@example.com", "password123", "Me Test")

	w := env.request("GET", "/api/v1/auth/me", nil, token)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}

	var got model.User
	json.NewDecoder(w.Body).Decode(&got)
	if got.ID != user.ID {
		t.Fatalf("expected user ID %s, got %s", user.ID, got.ID)
	}
}

func TestMeUnauthorized(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("GET", "/api/v1/auth/me", nil, "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}
}

// ─── Address Tests ──────────────────────────────────────────

func TestAddressCRUD(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "addr@example.com", "password123", "Addr Test")

	// Create
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "123 Main St", City: "Istanbul", PostCode: "34000", Country: "TR",
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create: expected 201, got %d: %s", w.Code, w.Body.String())
	}

	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)
	if addr.Label != "Home" {
		t.Fatalf("expected label Home, got %s", addr.Label)
	}

	// List
	w = env.request("GET", "/api/v1/addresses", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("list: expected 200, got %d", w.Code)
	}
	var addresses []model.Address
	json.NewDecoder(w.Body).Decode(&addresses)
	if len(addresses) != 1 {
		t.Fatalf("expected 1 address, got %d", len(addresses))
	}

	// Get
	w = env.request("GET", "/api/v1/addresses/"+addr.ID, nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("get: expected 200, got %d", w.Code)
	}

	// Update
	newLabel := "Work"
	w = env.request("PUT", "/api/v1/addresses/"+addr.ID, model.UpdateAddressRequest{
		Label: &newLabel,
	}, token)
	if w.Code != http.StatusOK {
		t.Fatalf("update: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var updated model.Address
	json.NewDecoder(w.Body).Decode(&updated)
	if updated.Label != "Work" {
		t.Fatalf("expected label Work, got %s", updated.Label)
	}

	// Delete
	w = env.request("DELETE", "/api/v1/addresses/"+addr.ID, nil, token)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete: expected 204, got %d", w.Code)
	}

	// Verify deleted
	w = env.request("GET", "/api/v1/addresses/"+addr.ID, nil, token)
	if w.Code != http.StatusNotFound {
		t.Fatalf("after delete: expected 404, got %d", w.Code)
	}
}

func TestAddressIsolation(t *testing.T) {
	env := setupTestEnv(t)
	token1, _ := env.registerUser(t, "user1@example.com", "password123", "User1")
	token2, _ := env.registerUser(t, "user2@example.com", "password123", "User2")

	// User1 creates an address
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Secret", Line1: "Hidden St", City: "Private", PostCode: "00000", Country: "XX",
	}, token1)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	// User2 cannot access it
	w = env.request("GET", "/api/v1/addresses/"+addr.ID, nil, token2)
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d — user isolation broken", w.Code)
	}

	// User2 cannot delete it
	w = env.request("DELETE", "/api/v1/addresses/"+addr.ID, nil, token2)
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d — user isolation broken", w.Code)
	}
}

// ─── Share Tests ────────────────────────────────────────────

func TestShareFlow(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "share@example.com", "password123", "Share Test")

	// Create address
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "456 Token Ave", City: "Berlin", PostCode: "10115", Country: "DE",
	}, token)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	// Create share
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic,
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create share: expected 201, got %d: %s", w.Code, w.Body.String())
	}

	var shareResp struct {
		Share model.Share `json:"share"`
		URL   string      `json:"url"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)
	if shareResp.Share.Token == "" {
		t.Fatal("expected share token")
	}
	if shareResp.URL == "" {
		t.Fatal("expected share URL")
	}

	// Resolve token — no auth needed
	w = env.request("GET", "/api/v1/resolve/"+shareResp.Share.Token, nil, "")
	if w.Code != http.StatusOK {
		t.Fatalf("resolve: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var resolveResp model.ResolveResponse
	json.NewDecoder(w.Body).Decode(&resolveResp)
	if resolveResp.Address.Line1 != "456 Token Ave" {
		t.Fatalf("expected '456 Token Ave', got '%s'", resolveResp.Address.Line1)
	}

	// Check access logs
	w = env.request("GET", "/api/v1/shares/"+shareResp.Share.ID+"/accesses", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("access logs: expected 200, got %d", w.Code)
	}
	var logs []model.AccessLog
	json.NewDecoder(w.Body).Decode(&logs)
	if len(logs) != 1 {
		t.Fatalf("expected 1 access log, got %d", len(logs))
	}

	// List shares
	w = env.request("GET", "/api/v1/shares", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("list shares: expected 200, got %d", w.Code)
	}
	var shares []model.Share
	json.NewDecoder(w.Body).Decode(&shares)
	if len(shares) != 1 {
		t.Fatalf("expected 1 share, got %d", len(shares))
	}

	// Revoke
	w = env.request("PATCH", "/api/v1/shares/"+shareResp.Share.ID+"/revoke", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("revoke: expected 200, got %d", w.Code)
	}

	// Resolve after revoke — should fail
	w = env.request("GET", "/api/v1/resolve/"+shareResp.Share.Token, nil, "")
	if w.Code != http.StatusGone {
		t.Fatalf("resolve after revoke: expected 410, got %d", w.Code)
	}
}

func TestShareWithPin(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "pin@example.com", "password123", "Pin Test")

	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "789 Pin St", City: "Paris", PostCode: "75001", Country: "FR",
	}, token)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	// Create share with PIN
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Pin: "1234",
	}, token)
	var shareResp struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)

	if !shareResp.Share.HasPin {
		t.Fatal("expected has_pin to be true")
	}
	resolvePath := "/api/v1/resolve/" + shareResp.Share.Token
	pin := func(v string) map[string]string { return map[string]string{"X-AddrPass-Pin": v} }

	// Resolve without PIN — should fail
	w = env.request("GET", resolvePath, nil, "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("no pin: expected 403, got %d", w.Code)
	}

	// Resolve with wrong PIN
	w = env.requestH("GET", resolvePath, nil, "", pin("0000"))
	if w.Code != http.StatusForbidden {
		t.Fatalf("wrong pin: expected 403, got %d", w.Code)
	}

	// The PIN is no longer read from the query string
	w = env.request("GET", resolvePath+"?pin=1234", nil, "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("pin in query string: expected 403, got %d", w.Code)
	}

	// Resolve with correct PIN in the header
	w = env.requestH("GET", resolvePath, nil, "", pin("1234"))
	if w.Code != http.StatusOK {
		t.Fatalf("correct pin: expected 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestShareMaxAccesses(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "max@example.com", "password123", "Max Test")

	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "1 Max St", City: "London", PostCode: "EC1A", Country: "GB",
	}, token)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	// Create share with max 2 accesses
	maxAccesses := 2
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, MaxAccesses: &maxAccesses,
	}, token)
	var shareResp struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)

	// Access 1 — OK
	w = env.request("GET", "/api/v1/resolve/"+shareResp.Share.Token, nil, "")
	if w.Code != http.StatusOK {
		t.Fatalf("access 1: expected 200, got %d", w.Code)
	}

	// Access 2 — OK
	w = env.request("GET", "/api/v1/resolve/"+shareResp.Share.Token, nil, "")
	if w.Code != http.StatusOK {
		t.Fatalf("access 2: expected 200, got %d", w.Code)
	}

	// Access 3 — should fail
	w = env.request("GET", "/api/v1/resolve/"+shareResp.Share.Token, nil, "")
	if w.Code != http.StatusGone {
		t.Fatalf("access 3: expected 410, got %d", w.Code)
	}
}

func TestQRCode(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "qr@example.com", "password123", "QR Test")

	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "QR Lane", City: "Tokyo", PostCode: "100-0001", Country: "JP",
	}, token)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic,
	}, token)
	var shareResp struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)

	// Get QR code
	w = env.request("GET", "/api/v1/qr/"+shareResp.Share.Token, nil, "")
	if w.Code != http.StatusOK {
		t.Fatalf("qr: expected 200, got %d", w.Code)
	}
	if w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected image/png, got %s", w.Header().Get("Content-Type"))
	}
	if w.Body.Len() < 100 {
		t.Fatal("QR code PNG seems too small")
	}
}

func TestResolveNotFound(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("GET", "/api/v1/resolve/nonexistent-token", nil, "")
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", w.Code)
	}
}

// ─── Phase 2: Business & API Key Tests ──────────────────────

func TestBusinessAndAPIKeyFlow(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "biz@example.com", "password123", "Biz Owner")

	// Create business
	w := env.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{
		Name: "DHL Test",
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create business: expected 201, got %d: %s", w.Code, w.Body.String())
	}
	var biz model.Business
	json.NewDecoder(w.Body).Decode(&biz)
	if biz.Name != "DHL Test" {
		t.Fatalf("expected name 'DHL Test', got '%s'", biz.Name)
	}

	// List businesses
	w = env.request("GET", "/api/v1/businesses", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("list businesses: expected 200, got %d", w.Code)
	}
	var businesses []model.Business
	json.NewDecoder(w.Body).Decode(&businesses)
	if len(businesses) != 1 {
		t.Fatalf("expected 1 business, got %d", len(businesses))
	}

	// Create API key
	w = env.request("POST", "/api/v1/businesses/"+biz.ID+"/api-keys", model.CreateAPIKeyRequest{
		Name:   "Production Key",
		Scopes: []string{"delivery"},
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create api key: expected 201, got %d: %s", w.Code, w.Body.String())
	}
	var keyResp model.CreateAPIKeyResponse
	json.NewDecoder(w.Body).Decode(&keyResp)
	if keyResp.ClientSecret == "" {
		t.Fatal("expected client_secret")
	}
	if keyResp.APIKey.ClientID == "" {
		t.Fatal("expected client_id")
	}

	// List API keys
	w = env.request("GET", "/api/v1/businesses/"+biz.ID+"/api-keys", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("list api keys: expected 200, got %d", w.Code)
	}
	var keys []model.APIKey
	json.NewDecoder(w.Body).Decode(&keys)
	if len(keys) != 1 {
		t.Fatalf("expected 1 key, got %d", len(keys))
	}

	// OAuth token exchange
	w = env.request("POST", "/api/v1/oauth/token", model.OAuthTokenRequest{
		GrantType:    "client_credentials",
		ClientID:     keyResp.APIKey.ClientID,
		ClientSecret: keyResp.ClientSecret,
	}, "")
	if w.Code != http.StatusOK {
		t.Fatalf("oauth token: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var oauthResp model.OAuthTokenResponse
	json.NewDecoder(w.Body).Decode(&oauthResp)
	if oauthResp.AccessToken == "" {
		t.Fatal("expected access_token")
	}
	if oauthResp.TokenType != "Bearer" {
		t.Fatalf("expected Bearer, got %s", oauthResp.TokenType)
	}

	// Revoke API key
	w = env.request("PATCH", "/api/v1/api-keys/"+keyResp.APIKey.ID+"/revoke", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("revoke key: expected 200, got %d", w.Code)
	}

	// OAuth should fail now
	w = env.request("POST", "/api/v1/oauth/token", model.OAuthTokenRequest{
		GrantType:    "client_credentials",
		ClientID:     keyResp.APIKey.ClientID,
		ClientSecret: keyResp.ClientSecret,
	}, "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("oauth after revoke: expected 401, got %d", w.Code)
	}
}

func TestOAuthInvalidCredentials(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("POST", "/api/v1/oauth/token", model.OAuthTokenRequest{
		GrantType:    "client_credentials",
		ClientID:     "nonexistent",
		ClientSecret: "wrong",
	}, "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}
}

func TestOAuthInvalidGrantType(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("POST", "/api/v1/oauth/token", model.OAuthTokenRequest{
		GrantType: "authorization_code",
	}, "")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", w.Code)
	}
}

// ─── Phase 2: Scoped Access Tests ───────────────────────────

func TestScopedAccess(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "scope@example.com", "password123", "Scope Test")

	// Create address with all fields
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "100 Scope St", Line2: "Apt 5", City: "Munich",
		State: "Bavaria", PostCode: "80331", Country: "DE", Phone: "+49123456",
	}, token)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	// Test "full" scope — all fields returned
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Scope: model.ScopeFull,
	}, token)
	var fullShare struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&fullShare)

	w = env.request("GET", "/api/v1/resolve/"+fullShare.Share.Token, nil, "")
	var fullResp model.ResolveResponse
	json.NewDecoder(w.Body).Decode(&fullResp)
	if fullResp.Address.Phone != "+49123456" {
		t.Fatalf("full scope: expected phone, got '%s'", fullResp.Address.Phone)
	}
	if fullResp.Scope != "full" {
		t.Fatalf("expected scope 'full', got '%s'", fullResp.Scope)
	}

	// Test "delivery" scope — no phone
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Scope: model.ScopeDelivery,
	}, token)
	var delShare struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&delShare)

	w = env.request("GET", "/api/v1/resolve/"+delShare.Share.Token, nil, "")
	var delResp model.ResolveResponse
	json.NewDecoder(w.Body).Decode(&delResp)
	if delResp.Address.Phone != "" {
		t.Fatalf("delivery scope: phone should be empty, got '%s'", delResp.Address.Phone)
	}
	if delResp.Address.Line1 != "100 Scope St" {
		t.Fatalf("delivery scope: expected line1, got '%s'", delResp.Address.Line1)
	}

	// Test "zone" scope — only city, state, post_code, country
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Scope: model.ScopeZone,
	}, token)
	var zoneShare struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&zoneShare)

	w = env.request("GET", "/api/v1/resolve/"+zoneShare.Share.Token, nil, "")
	var zoneResp model.ResolveResponse
	json.NewDecoder(w.Body).Decode(&zoneResp)
	if zoneResp.Address.Line1 != "" {
		t.Fatalf("zone scope: line1 should be empty, got '%s'", zoneResp.Address.Line1)
	}
	if zoneResp.Address.City != "Munich" {
		t.Fatalf("zone scope: expected city Munich, got '%s'", zoneResp.Address.City)
	}

	// Test "verify" scope — only country
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Scope: model.ScopeVerify,
	}, token)
	var verifyShare struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&verifyShare)

	w = env.request("GET", "/api/v1/resolve/"+verifyShare.Share.Token, nil, "")
	var verifyResp model.ResolveResponse
	json.NewDecoder(w.Body).Decode(&verifyResp)
	if verifyResp.Address.City != "" {
		t.Fatalf("verify scope: city should be empty, got '%s'", verifyResp.Address.City)
	}
	if verifyResp.Address.Country != "DE" {
		t.Fatalf("verify scope: expected country DE, got '%s'", verifyResp.Address.Country)
	}
}

// ─── Phase 2: Webhook Tests ────────────────────────────────

func TestWebhookCRUD(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "wh@example.com", "password123", "Webhook Test")

	// Create webhook
	w := env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{
		URL: "https://example.com/webhook",
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create webhook: expected 201, got %d: %s", w.Code, w.Body.String())
	}
	var wh model.Webhook
	json.NewDecoder(w.Body).Decode(&wh)
	if wh.URL != "https://example.com/webhook" {
		t.Fatalf("expected URL, got '%s'", wh.URL)
	}
	if wh.Secret == "" {
		t.Fatal("expected webhook secret")
	}

	// List webhooks
	w = env.request("GET", "/api/v1/webhooks", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("list webhooks: expected 200, got %d", w.Code)
	}
	var webhooks []model.Webhook
	json.NewDecoder(w.Body).Decode(&webhooks)
	if len(webhooks) != 1 {
		t.Fatalf("expected 1 webhook, got %d", len(webhooks))
	}

	// Delete webhook
	w = env.request("DELETE", "/api/v1/webhooks/"+wh.ID, nil, token)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete webhook: expected 204, got %d", w.Code)
	}

	// Verify deleted
	w = env.request("GET", "/api/v1/webhooks", nil, token)
	json.NewDecoder(w.Body).Decode(&webhooks)
	if len(webhooks) != 0 {
		t.Fatalf("expected 0 webhooks, got %d", len(webhooks))
	}
}

// ─── Phase 3: Delegation Tests ──────────────────────────────

func TestDelegationFlow(t *testing.T) {
	env := setupTestEnv(t)
	userToken, _ := env.registerUser(t, "owner@example.com", "password123", "Owner")

	// Create address + share
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "10 Delegation Rd", City: "Berlin", PostCode: "10115", Country: "DE", Phone: "+4930123",
	}, userToken)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Scope: model.ScopeFull,
	}, userToken)
	var shareResp struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)

	// Create a business to delegate to
	w = env.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{Name: "DHL Express"}, userToken)
	var biz model.Business
	json.NewDecoder(w.Body).Decode(&biz)

	// Delegate share to business with "delivery" scope
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: shareResp.Share.ID, ToBusinessID: biz.ID, Scope: model.ScopeDelivery, Note: "For package #1234",
	}, userToken)
	if w.Code != http.StatusCreated {
		t.Fatalf("create delegation: expected 201, got %d: %s", w.Code, w.Body.String())
	}
	var delegation model.Delegation
	json.NewDecoder(w.Body).Decode(&delegation)
	if delegation.ToBusinessID != biz.ID {
		t.Fatalf("expected to_business_id %s, got %s", biz.ID, delegation.ToBusinessID)
	}
	if string(delegation.Scope) != "delivery" {
		t.Fatalf("expected scope delivery, got %s", delegation.Scope)
	}

	// List delegations for share
	w = env.request("GET", "/api/v1/shares/"+shareResp.Share.ID+"/delegations", nil, userToken)
	if w.Code != http.StatusOK {
		t.Fatalf("list delegations: expected 200, got %d", w.Code)
	}
	var delegations []model.Delegation
	json.NewDecoder(w.Body).Decode(&delegations)
	if len(delegations) != 1 {
		t.Fatalf("expected 1 delegation, got %d", len(delegations))
	}

	// Revoke delegation
	w = env.request("PATCH", "/api/v1/delegations/"+delegation.ID+"/revoke", nil, userToken)
	if w.Code != http.StatusOK {
		t.Fatalf("revoke delegation: expected 200, got %d", w.Code)
	}

	// Verify revoked
	w = env.request("GET", "/api/v1/shares/"+shareResp.Share.ID+"/delegations", nil, userToken)
	json.NewDecoder(w.Body).Decode(&delegations)
	if delegations[0].Active {
		t.Fatal("expected delegation to be inactive")
	}
}

func TestDelegationScopeEnforcement(t *testing.T) {
	env := setupTestEnv(t)
	userToken, _ := env.registerUser(t, "scope-enforce@example.com", "password123", "Enforcer")

	// Create address + share with "zone" scope
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Office", Line1: "Zone St", City: "Vienna", PostCode: "1010", Country: "AT",
	}, userToken)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic, Scope: model.ScopeZone,
	}, userToken)
	var shareResp struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)

	// Create business
	w = env.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{Name: "Test Corp"}, userToken)
	var biz model.Business
	json.NewDecoder(w.Body).Decode(&biz)

	// Try to delegate with "full" scope — should fail (share is only "zone")
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: shareResp.Share.ID, ToBusinessID: biz.ID, Scope: model.ScopeFull,
	}, userToken)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("scope upgrade: expected 400, got %d: %s", w.Code, w.Body.String())
	}

	// Delegate with "zone" scope — should work
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: shareResp.Share.ID, ToBusinessID: biz.ID, Scope: model.ScopeZone,
	}, userToken)
	if w.Code != http.StatusCreated {
		t.Fatalf("zone delegation: expected 201, got %d: %s", w.Code, w.Body.String())
	}

	// Delegate with "verify" scope — should work (lower than zone)
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: shareResp.Share.ID, ToBusinessID: biz.ID, Scope: model.ScopeVerify,
	}, userToken)
	if w.Code != http.StatusCreated {
		t.Fatalf("verify delegation: expected 201, got %d: %s", w.Code, w.Body.String())
	}
}

// ─── Phase 3: Label Tests ───────────────────────────────────

func TestLabelCreation(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "label@example.com", "password123", "Label Test")

	// Create address + share
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "Label Lane 42", City: "Istanbul", PostCode: "34000", Country: "TR",
	}, token)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessPublic,
	}, token)
	var shareResp struct {
		Share model.Share `json:"share"`
	}
	json.NewDecoder(w.Body).Decode(&shareResp)

	// Create label
	w = env.request("POST", "/api/v1/labels", model.CreateLabelRequest{
		ShareID: shareResp.Share.ID,
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create label: expected 201, got %d: %s", w.Code, w.Body.String())
	}
	var labelResp model.LabelResponse
	json.NewDecoder(w.Body).Decode(&labelResp)

	if labelResp.Label.ReferenceCode == "" {
		t.Fatal("expected reference code")
	}
	if labelResp.Label.ZoneCode == "" {
		t.Fatal("expected zone code")
	}
	// Zone code should be "TR-IST-340"
	if labelResp.Label.ZoneCode != "TR-IST-340" {
		t.Fatalf("expected zone code TR-IST-340, got %s", labelResp.Label.ZoneCode)
	}
	if labelResp.QRCodeURL == "" {
		t.Fatal("expected QR code URL")
	}

	// Get label image
	w = env.request("GET", "/api/v1/labels/"+labelResp.Label.ReferenceCode+"/image", nil, "")
	if w.Code != http.StatusOK {
		t.Fatalf("label image: expected 200, got %d", w.Code)
	}
	if w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected image/png, got %s", w.Header().Get("Content-Type"))
	}
	// Check reference and zone in headers
	if w.Header().Get("X-Label-Reference") != labelResp.Label.ReferenceCode {
		t.Fatalf("expected reference in header")
	}
	if w.Header().Get("X-Label-Zone") != "TR-IST-340" {
		t.Fatalf("expected zone in header, got %s", w.Header().Get("X-Label-Zone"))
	}
}

// ─── Phase 2.5: OAuth Authorization Code Flow Tests ─────────

func TestOAuthAuthorizationCodeFlow(t *testing.T) {
	env := setupTestEnv(t)
	userToken, _ := env.registerUser(t, "oauth-user@example.com", "password123", "OAuth User")

	// Create address
	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "1 OAuth St", City: "Amsterdam", PostCode: "1012", Country: "NL", Phone: "+31123",
	}, userToken)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	// Create business
	w = env.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{Name: "ShopMart"}, userToken)
	var biz model.Business
	json.NewDecoder(w.Body).Decode(&biz)

	// Create OAuth app
	w = env.request("POST", "/api/v1/businesses/"+biz.ID+"/oauth-apps", model.CreateOAuthAppRequest{
		Name:         "ShopMart Checkout",
		RedirectURIs: []string{"https://shopmart.com/callback"},
	}, userToken)
	if w.Code != http.StatusCreated {
		t.Fatalf("create oauth app: expected 201, got %d: %s", w.Code, w.Body.String())
	}
	var appResp model.CreateOAuthAppResponse
	json.NewDecoder(w.Body).Decode(&appResp)
	if appResp.ClientSecret == "" {
		t.Fatal("expected client_secret")
	}

	// Step 1: Get authorize data (consent screen info)
	w = env.request("GET", "/api/v1/oauth/authorize?client_id="+appResp.App.ClientID+"&redirect_uri=https://shopmart.com/callback&scope=delivery&state=xyz123", nil, userToken)
	if w.Code != http.StatusOK {
		t.Fatalf("authorize: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var consentData model.ConsentPageData
	json.NewDecoder(w.Body).Decode(&consentData)
	if consentData.App.Name != "ShopMart Checkout" {
		t.Fatalf("expected app name, got %s", consentData.App.Name)
	}
	if len(consentData.Addresses) != 1 {
		t.Fatalf("expected 1 address, got %d", len(consentData.Addresses))
	}

	// Step 2: User consents
	w = env.request("POST", "/api/v1/oauth/consent", model.ConsentRequest{
		ClientID:    appResp.App.ClientID,
		RedirectURI: "https://shopmart.com/callback",
		Scope:       "delivery",
		State:       "xyz123",
		AddressID:   addr.ID,
	}, userToken)
	if w.Code != http.StatusOK {
		t.Fatalf("consent: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var consentResp struct {
		RedirectURL string `json:"redirect_url"`
		Code        string `json:"code"`
	}
	json.NewDecoder(w.Body).Decode(&consentResp)
	if consentResp.Code == "" {
		t.Fatal("expected authorization code")
	}

	// Step 3: Exchange code for token
	w = env.request("POST", "/api/v1/oauth/token", model.TokenExchangeRequest{
		GrantType:    "authorization_code",
		Code:         consentResp.Code,
		ClientID:     appResp.App.ClientID,
		ClientSecret: appResp.ClientSecret,
		RedirectURI:  "https://shopmart.com/callback",
	}, "")
	if w.Code != http.StatusOK {
		t.Fatalf("exchange: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var tokenResp model.TokenExchangeResponse
	json.NewDecoder(w.Body).Decode(&tokenResp)
	if tokenResp.AccessToken == "" {
		t.Fatal("expected access_token")
	}
	if tokenResp.ShareToken == "" {
		t.Fatal("expected share_token")
	}
	if tokenResp.Scope != "delivery" {
		t.Fatalf("expected scope delivery, got %s", tokenResp.Scope)
	}

	// Step 4: The share created by the consent flow is bound to the business.
	// The bare token resolves for nobody else: a leaked token is not an address.
	w = env.request("GET", "/api/v1/resolve/"+tokenResp.ShareToken, nil, "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous resolve of authenticated share: expected 401, got %d: %s", w.Code, w.Body.String())
	}
	w = env.request("GET", "/api/v1/resolve/"+tokenResp.ShareToken, nil, userToken)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("user-token resolve of authenticated share: expected 401, got %d", w.Code)
	}

	// The business resolves it with the access token it was issued.
	w = env.request("GET", "/api/v1/resolve/"+tokenResp.ShareToken, nil, tokenResp.AccessToken)
	if w.Code != http.StatusOK {
		t.Fatalf("resolve: expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var resolveResp model.ResolveResponse
	json.NewDecoder(w.Body).Decode(&resolveResp)
	if resolveResp.Address.Line1 != "1 OAuth St" {
		t.Fatalf("expected '1 OAuth St', got '%s'", resolveResp.Address.Line1)
	}
	// Delivery scope: no phone
	if resolveResp.Address.Phone != "" {
		t.Fatalf("delivery scope should not include phone, got '%s'", resolveResp.Address.Phone)
	}
}

func TestOAuthInvalidRedirectURI(t *testing.T) {
	env := setupTestEnv(t)
	userToken, _ := env.registerUser(t, "oauth-bad@example.com", "password123", "Bad OAuth")

	w := env.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{Name: "BadApp"}, userToken)
	var biz model.Business
	json.NewDecoder(w.Body).Decode(&biz)

	w = env.request("POST", "/api/v1/businesses/"+biz.ID+"/oauth-apps", model.CreateOAuthAppRequest{
		Name: "BadApp", RedirectURIs: []string{"https://good.com/callback"},
	}, userToken)
	var appResp model.CreateOAuthAppResponse
	json.NewDecoder(w.Body).Decode(&appResp)

	// Try authorize with wrong redirect URI
	w = env.request("GET", "/api/v1/oauth/authorize?client_id="+appResp.App.ClientID+"&redirect_uri=https://evil.com/steal&scope=full", nil, userToken)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("bad redirect: expected 400, got %d", w.Code)
	}
}

func TestOAuthCodeReuse(t *testing.T) {
	env := setupTestEnv(t)
	userToken, _ := env.registerUser(t, "oauth-reuse@example.com", "password123", "Reuse")

	w := env.request("POST", "/api/v1/addresses", model.CreateAddressRequest{
		Label: "Home", Line1: "Reuse St", City: "Rome", PostCode: "00100", Country: "IT",
	}, userToken)
	var addr model.Address
	json.NewDecoder(w.Body).Decode(&addr)

	w = env.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{Name: "ReuseApp"}, userToken)
	var biz model.Business
	json.NewDecoder(w.Body).Decode(&biz)

	w = env.request("POST", "/api/v1/businesses/"+biz.ID+"/oauth-apps", model.CreateOAuthAppRequest{
		Name: "ReuseApp", RedirectURIs: []string{"https://reuse.com/cb"},
	}, userToken)
	var appResp model.CreateOAuthAppResponse
	json.NewDecoder(w.Body).Decode(&appResp)

	// Get code
	w = env.request("POST", "/api/v1/oauth/consent", model.ConsentRequest{
		ClientID: appResp.App.ClientID, RedirectURI: "https://reuse.com/cb", Scope: "full", AddressID: addr.ID,
	}, userToken)
	var consentResp struct {
		Code string `json:"code"`
	}
	json.NewDecoder(w.Body).Decode(&consentResp)

	// First exchange — OK
	w = env.request("POST", "/api/v1/oauth/token", model.TokenExchangeRequest{
		GrantType: "authorization_code", Code: consentResp.Code,
		ClientID: appResp.App.ClientID, ClientSecret: appResp.ClientSecret, RedirectURI: "https://reuse.com/cb",
	}, "")
	if w.Code != http.StatusOK {
		t.Fatalf("first exchange: expected 200, got %d", w.Code)
	}

	// Second exchange — should fail (code already used)
	w = env.request("POST", "/api/v1/oauth/token", model.TokenExchangeRequest{
		GrantType: "authorization_code", Code: consentResp.Code,
		ClientID: appResp.App.ClientID, ClientSecret: appResp.ClientSecret, RedirectURI: "https://reuse.com/cb",
	}, "")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("code reuse: expected 400, got %d", w.Code)
	}
}

// ─── Shared helpers for the security and delivery tests ─────

func decode(t *testing.T, w *httptest.ResponseRecorder, v interface{}) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), v); err != nil {
		t.Fatalf("decode response %q: %v", w.Body.String(), err)
	}
}

func expectStatus(t *testing.T, w *httptest.ResponseRecorder, want int, what string) {
	t.Helper()
	if w.Code != want {
		t.Fatalf("%s: expected %d, got %d: %s", what, want, w.Code, w.Body.String())
	}
}

func (e *testEnv) createAddress(t *testing.T, token string, req model.CreateAddressRequest) model.Address {
	t.Helper()
	w := e.request("POST", "/api/v1/addresses", req, token)
	expectStatus(t, w, http.StatusCreated, "create address")
	var addr model.Address
	decode(t, w, &addr)
	return addr
}

func (e *testEnv) createShare(t *testing.T, token string, req model.CreateShareRequest) model.Share {
	t.Helper()
	w := e.request("POST", "/api/v1/shares", req, token)
	expectStatus(t, w, http.StatusCreated, "create share")
	var resp struct {
		Share model.Share `json:"share"`
	}
	decode(t, w, &resp)
	return resp.Share
}

// createBusiness creates a business owned by the user and returns its id and
// a business access token obtained through the client_credentials grant.
func (e *testEnv) createBusiness(t *testing.T, userToken, name string, scopes ...string) (string, string) {
	t.Helper()
	w := e.request("POST", "/api/v1/businesses", model.CreateBusinessRequest{Name: name}, userToken)
	expectStatus(t, w, http.StatusCreated, "create business")
	var biz model.Business
	decode(t, w, &biz)

	w = e.request("POST", "/api/v1/businesses/"+biz.ID+"/api-keys", model.CreateAPIKeyRequest{Name: "key", Scopes: scopes}, userToken)
	expectStatus(t, w, http.StatusCreated, "create api key")
	var key model.CreateAPIKeyResponse
	decode(t, w, &key)

	w = e.request("POST", "/api/v1/oauth/token", model.OAuthTokenRequest{
		GrantType: "client_credentials", ClientID: key.APIKey.ClientID, ClientSecret: key.ClientSecret,
	}, "")
	expectStatus(t, w, http.StatusOK, "business token")
	var tok model.OAuthTokenResponse
	decode(t, w, &tok)
	return biz.ID, tok.AccessToken
}

func (e *testEnv) accessLogs(t *testing.T, userToken, shareID string) []model.AccessLog {
	t.Helper()
	w := e.request("GET", "/api/v1/shares/"+shareID+"/accesses", nil, userToken)
	expectStatus(t, w, http.StatusOK, "access logs")
	var logs []model.AccessLog
	decode(t, w, &logs)
	return logs
}

func (e *testEnv) queryInt(t *testing.T, sql string, args ...interface{}) int {
	t.Helper()
	var n int
	if err := e.pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("query %q: %v", sql, err)
	}
	return n
}

var homeAddress = model.CreateAddressRequest{
	Label: "Home", Recipient: "Ada Lovelace", Line1: "12 Vault Street", Line2: "Flat 3", City: "Berlin",
	State: "BE", PostCode: "10115", Country: "DE", Phone: "+49301234567",
}

// ─── 1. Encrypted vault ─────────────────────────────────────

func TestAddressEncryptedAtRest(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	token, user := env.registerUser(t, "vault@example.com", "password123", "Vault")

	addr := env.createAddress(t, token, homeAddress)
	if addr.Line1 != "12 Vault Street" || addr.Recipient != "Ada Lovelace" || addr.Phone != "+49301234567" {
		t.Fatalf("create response lost fields: %+v", addr)
	}

	// Nothing personal is stored in the clear: the table has no plaintext
	// columns left, and the row as stored does not contain the address.
	if c := env.queryInt(t, `SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'addresses'
		AND column_name IN ('line1', 'line2', 'city', 'state', 'post_code', 'country', 'phone')`); c != 0 {
		t.Fatalf("addresses still has %d plaintext columns", c)
	}
	var sealed []byte
	if err := env.pool.QueryRow(ctx, `SELECT encrypted_fields FROM addresses WHERE id = $1`, addr.ID).Scan(&sealed); err != nil {
		t.Fatal(err)
	}
	if len(sealed) == 0 {
		t.Fatal("encrypted_fields is empty")
	}
	for _, secret := range []string{"Vault Street", "Ada Lovelace", "Berlin", "10115", "+49301234567"} {
		if bytes.Contains(sealed, []byte(secret)) {
			t.Fatalf("ciphertext contains plaintext %q", secret)
		}
	}
	var wrappedKey []byte
	if err := env.pool.QueryRow(ctx, `SELECT address_key FROM users WHERE id = $1`, user.ID).Scan(&wrappedKey); err != nil || len(wrappedKey) == 0 {
		t.Fatalf("expected a wrapped per-user data key, err=%v len=%d", err, len(wrappedKey))
	}

	// Reads decrypt transparently.
	w := env.request("GET", "/api/v1/addresses/"+addr.ID, nil, token)
	expectStatus(t, w, http.StatusOK, "get address")
	var got model.Address
	decode(t, w, &got)
	if got.Line1 != "12 Vault Street" || got.City != "Berlin" || got.PostCode != "10115" || got.Recipient != "Ada Lovelace" {
		t.Fatalf("get returned wrong data: %+v", got)
	}

	// A partial update keeps the untouched fields and stays encrypted.
	newCity := "Hamburg"
	w = env.request("PUT", "/api/v1/addresses/"+addr.ID, model.UpdateAddressRequest{City: &newCity}, token)
	expectStatus(t, w, http.StatusOK, "update address")
	decode(t, w, &got)
	if got.City != "Hamburg" || got.Line1 != "12 Vault Street" || got.Phone != "+49301234567" {
		t.Fatalf("update returned wrong data: %+v", got)
	}
	if err := env.pool.QueryRow(ctx, `SELECT encrypted_fields FROM addresses WHERE id = $1`, addr.ID).Scan(&sealed); err != nil {
		t.Fatal(err)
	}
	if len(sealed) == 0 || bytes.Contains(sealed, []byte("Hamburg")) {
		t.Fatal("update stored the new city in the clear")
	}
	empty := ""
	w = env.request("PUT", "/api/v1/addresses/"+addr.ID, model.UpdateAddressRequest{Line1: &empty}, token)
	expectStatus(t, w, http.StatusBadRequest, "update clearing a required field")

	// Ciphertext is bound to its row: moved onto another address it does not open.
	other := env.createAddress(t, token, model.CreateAddressRequest{Line1: "Other 1", City: "Paris", PostCode: "75001", Country: "FR"})
	if _, err := env.pool.Exec(ctx,
		`UPDATE addresses SET encrypted_fields = (SELECT encrypted_fields FROM addresses WHERE id = $1) WHERE id = $2`,
		addr.ID, other.ID); err != nil {
		t.Fatal(err)
	}
	w = env.request("GET", "/api/v1/addresses/"+other.ID, nil, token)
	expectStatus(t, w, http.StatusInternalServerError, "get address with transplanted ciphertext")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("transplanted ciphertext was decrypted")
	}
}

func TestPinIsHashedAndNeverReturned(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	token, _ := env.registerUser(t, "pinhash@example.com", "password123", "Pin Hash")
	addr := env.createAddress(t, token, homeAddress)

	w := env.request("POST", "/api/v1/shares", model.CreateShareRequest{AddressID: addr.ID, Pin: "8642"}, token)
	expectStatus(t, w, http.StatusCreated, "create share")
	createBody := w.Body.String()
	var created struct {
		Share model.Share `json:"share"`
	}
	decode(t, w, &created)

	if c := env.queryInt(t, `SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'shares' AND column_name = 'pin'`); c != 0 {
		t.Fatal("shares still has a plaintext pin column")
	}
	var pinHash string
	if err := env.pool.QueryRow(ctx, `SELECT pin_hash FROM shares WHERE id = $1`, created.Share.ID).Scan(&pinHash); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(pinHash, "$2") {
		t.Fatalf("pin_hash is not a bcrypt hash: %q", pinHash)
	}

	w = env.request("GET", "/api/v1/shares", nil, token)
	expectStatus(t, w, http.StatusOK, "list shares")
	for name, body := range map[string]string{"create": createBody, "list": w.Body.String()} {
		if strings.Contains(body, "8642") || strings.Contains(body, pinHash) || strings.Contains(body, `"pin"`) || strings.Contains(body, "pin_hash") {
			t.Fatalf("%s response leaks the pin: %s", name, body)
		}
		if !strings.Contains(body, `"has_pin":true`) {
			t.Fatalf("%s response should report has_pin: %s", name, body)
		}
	}

	noPin := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})
	if noPin.HasPin {
		t.Fatal("share without pin reports has_pin")
	}
	w = env.request("POST", "/api/v1/shares", model.CreateShareRequest{AddressID: addr.ID, Pin: "12"}, token)
	expectStatus(t, w, http.StatusBadRequest, "too-short pin")
}

func TestShareMustPointAtOwnAddress(t *testing.T) {
	env := setupTestEnv(t)
	aliceToken, _ := env.registerUser(t, "alice@example.com", "password123", "Alice")
	malloryToken, _ := env.registerUser(t, "mallory@example.com", "password123", "Mallory")
	addr := env.createAddress(t, aliceToken, homeAddress)

	w := env.request("POST", "/api/v1/shares", model.CreateShareRequest{AddressID: addr.ID}, malloryToken)
	expectStatus(t, w, http.StatusNotFound, "share of someone else's address")
	if n := env.queryInt(t, `SELECT COUNT(*) FROM shares`); n != 0 {
		t.Fatalf("a share was created for a foreign address (%d rows)", n)
	}
}

// ─── 4. Atomic resolve ──────────────────────────────────────

func TestResolveMaxAccessesIsAtomic(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "atomic@example.com", "password123", "Atomic")
	addr := env.createAddress(t, token, homeAddress)
	max := 3
	share := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID, MaxAccesses: &max})

	const attempts = 24
	codes := make([]int, attempts)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < attempts; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			codes[i] = env.request("GET", "/api/v1/resolve/"+share.Token, nil, "").Code
		}(i)
	}
	close(start)
	wg.Wait()

	ok, gone := 0, 0
	for _, c := range codes {
		switch c {
		case http.StatusOK:
			ok++
		case http.StatusGone:
			gone++
		default:
			t.Fatalf("unexpected status %d (all: %v)", c, codes)
		}
	}
	if ok != max || gone != attempts-max {
		t.Fatalf("expected exactly %d successes and %d refusals, got %d and %d", max, attempts-max, ok, gone)
	}
	if n := env.queryInt(t, `SELECT access_count FROM shares WHERE id = $1`, share.ID); n != max {
		t.Fatalf("access_count = %d, want %d", n, max)
	}
	if n := env.queryInt(t, `SELECT COUNT(*) FROM access_logs WHERE share_id = $1`, share.ID); n != max {
		t.Fatalf("access log rows = %d, want %d", n, max)
	}
	if n := env.queryInt(t, `SELECT resolutions FROM usage_records WHERE user_id = $1`, share.UserID); n != max {
		t.Fatalf("usage counter = %d, want %d", n, max)
	}
}

func TestResolutionLimitRefusalConsumesNothing(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	token, user := env.registerUser(t, "limit@example.com", "password123", "Limit")
	addr := env.createAddress(t, token, homeAddress)
	share := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})

	// Free plan: 250 resolutions per month, hard limit. Put the owner one short of it.
	if _, err := env.pool.Exec(ctx,
		`INSERT INTO usage_records (user_id, month, resolutions) VALUES ($1, $2, 249)`, user.ID, service.CurrentMonth()); err != nil {
		t.Fatal(err)
	}

	w := env.request("GET", "/api/v1/resolve/"+share.Token, nil, "")
	expectStatus(t, w, http.StatusOK, "250th resolution")

	for i := 0; i < 3; i++ {
		w = env.request("GET", "/api/v1/resolve/"+share.Token, nil, "")
		expectStatus(t, w, http.StatusPaymentRequired, "resolution over the limit")
		if strings.Contains(w.Body.String(), "Vault Street") {
			t.Fatal("refused request returned the address")
		}
	}

	if n := env.queryInt(t, `SELECT resolutions FROM usage_records WHERE user_id = $1`, user.ID); n != 250 {
		t.Fatalf("usage counter = %d, want 250 (refused requests must not be counted)", n)
	}
	if n := env.queryInt(t, `SELECT access_count FROM shares WHERE id = $1`, share.ID); n != 1 {
		t.Fatalf("access_count = %d, want 1 (refused requests must not be counted)", n)
	}
	if n := env.queryInt(t, `SELECT COUNT(*) FROM access_logs WHERE share_id = $1`, share.ID); n != 1 {
		t.Fatalf("access log rows = %d, want 1 (refused requests must not be logged as accesses)", n)
	}

	// Paid plans have a soft limit: still served, and counted for overage billing.
	if _, err := env.pool.Exec(ctx, `UPDATE users SET plan = 'pro' WHERE id = $1`, user.ID); err != nil {
		t.Fatal(err)
	}
	w = env.request("GET", "/api/v1/resolve/"+share.Token, nil, "")
	expectStatus(t, w, http.StatusOK, "resolution on a soft-limit plan")
	if n := env.queryInt(t, `SELECT resolutions FROM usage_records WHERE user_id = $1`, user.ID); n != 251 {
		t.Fatalf("usage counter = %d, want 251", n)
	}
}

// ─── 5. Client IP ───────────────────────────────────────────

func TestAccessLogIgnoresSpoofedForwardedFor(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "ip@example.com", "password123", "IP")
	addr := env.createAddress(t, token, homeAddress)
	share := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})

	// httptest requests arrive from 192.0.2.1, a public address: the header is not trusted.
	w := env.requestH("GET", "/api/v1/resolve/"+share.Token, nil, "", map[string]string{"X-Forwarded-For": "10.9.9.9"})
	expectStatus(t, w, http.StatusOK, "resolve")
	logs := env.accessLogs(t, token, share.ID)
	if len(logs) != 1 || logs[0].IP != "192.0.2.1" {
		t.Fatalf("expected the peer address 192.0.2.1 in the log, got %+v", logs)
	}
	if logs[0].Event != "resolve" || logs[0].Outcome != "allowed" {
		t.Fatalf("unexpected log entry: %+v", logs[0])
	}
}

// ─── 6. CORS ────────────────────────────────────────────────

func TestCORSPolicy(t *testing.T) {
	env := setupTestEnv(t)

	preflight := func(path, origin, method string) http.Header {
		req := httptest.NewRequest("OPTIONS", path, nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", method)
		req.Header.Set("Access-Control-Request-Headers", "authorization")
		w := httptest.NewRecorder()
		env.router.ServeHTTP(w, req)
		return w.Header()
	}

	// Credentialed API: only the configured web origin.
	h := preflight("/api/v1/addresses", testWebOrigin, "GET")
	if h.Get("Access-Control-Allow-Origin") != testWebOrigin || h.Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatalf("configured origin should be allowed with credentials, got %v", h)
	}
	h = preflight("/api/v1/addresses", "https://evil.example", "GET")
	if h.Get("Access-Control-Allow-Origin") != "" || h.Get("Access-Control-Allow-Credentials") != "" {
		t.Fatalf("foreign origin must get no CORS grant, got %v", h)
	}
	req := httptest.NewRequest("GET", "/api/v1/addresses", nil)
	req.Header.Set("Origin", "https://evil.example")
	w := httptest.NewRecorder()
	env.router.ServeHTTP(w, req)
	if got := w.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("foreign origin got Access-Control-Allow-Origin %q on a simple request", got)
	}

	// Public endpoints: any origin, never with credentials.
	for _, path := range []string{"/api/v1/resolve/some-token", "/widget.js"} {
		h = preflight(path, "https://shop.example", "GET")
		if h.Get("Access-Control-Allow-Origin") != "*" {
			t.Fatalf("%s should be open to any origin, got %v", path, h)
		}
		if h.Get("Access-Control-Allow-Credentials") != "" {
			t.Fatalf("%s must not allow credentials, got %v", path, h)
		}
	}
	req = httptest.NewRequest("OPTIONS", "/api/v1/resolve/some-token", nil)
	req.Header.Set("Origin", "https://shop.example")
	req.Header.Set("Access-Control-Request-Method", "GET")
	req.Header.Set("Access-Control-Request-Headers", "x-addrpass-pin")
	w = httptest.NewRecorder()
	env.router.ServeHTTP(w, req)
	if !strings.Contains(strings.ToLower(w.Header().Get("Access-Control-Allow-Headers")), "x-addrpass-pin") {
		t.Fatalf("resolve preflight must allow the X-AddrPass-Pin header, got %v", w.Header())
	}
}

// ─── 7. Widget ──────────────────────────────────────────────

func TestWidgetUsesCryptoRandomState(t *testing.T) {
	env := setupTestEnv(t)
	w := env.request("GET", "/widget.js", nil, "")
	expectStatus(t, w, http.StatusOK, "widget")
	js := w.Body.String()
	if strings.Contains(js, "Math.random") {
		t.Fatal("widget still uses Math.random")
	}
	if !strings.Contains(js, "getRandomValues") {
		t.Fatal("widget should build its state with crypto.getRandomValues")
	}
}

// ─── 8. Webhook SSRF ────────────────────────────────────────

func TestWebhookCreationRejectsUnsafeURLs(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "ssrf@example.com", "password123", "SSRF")

	for _, u := range []string{
		"http://example.com/hook",         // not https
		"ftp://example.com/hook",          // not https
		"https://127.0.0.1/hook",          // loopback
		"https://localhost/hook",          // loopback by name
		"https://[::1]/hook",              // loopback v6
		"https://10.0.0.5/hook",           // private
		"https://172.16.4.4/hook",         // private
		"https://192.168.1.1/hook",        // private
		"https://169.254.169.254/latest",  // cloud metadata (link-local)
		"https://100.64.1.1/hook",         // CGNAT
		"https://[fd00:ec2::254]/hook",    // metadata v6 (unique local)
		"https://[::ffff:127.0.0.1]/hook", // v4-mapped loopback
		"https://0.0.0.0/hook",            // unspecified
		"https://user:pass@example.com/h", // credentials in URL
		"https:///hook",                   // no host
		"not a url",
	} {
		w := env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{URL: u}, token)
		if w.Code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d: %s", u, w.Code, w.Body.String())
		}
	}
	w := env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{URL: "https://example.com/hook", Events: []string{"bogus"}}, token)
	expectStatus(t, w, http.StatusBadRequest, "unknown event")
	w = env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{URL: "https://example.com/hook", Events: []string{"access", "scan", "delivered"}}, token)
	expectStatus(t, w, http.StatusCreated, "valid webhook")
	if n := env.queryInt(t, `SELECT COUNT(*) FROM webhooks`); n != 1 {
		t.Fatalf("expected exactly the one valid webhook to be stored, got %d", n)
	}
}

// A webhook that already points at an internal address (stored before the
// guard existed, or a hostname that resolves inward) is refused at delivery.
func TestWebhookDeliveryRefusesInternalDestinations(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	token, user := env.registerUser(t, "ssrf-deliver@example.com", "password123", "SSRF")

	hits := 0
	var mu sync.Mutex
	internal := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		hits++
		mu.Unlock()
	}))
	defer internal.Close()

	if _, err := env.pool.Exec(ctx,
		`INSERT INTO webhooks (user_id, url, secret, events) VALUES ($1, $2, 's', '{access}')`, user.ID, internal.URL); err != nil {
		t.Fatal(err)
	}
	addr := env.createAddress(t, token, homeAddress)
	share := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})
	w := env.request("GET", "/api/v1/resolve/"+share.Token, nil, "")
	expectStatus(t, w, http.StatusOK, "resolve")
	env.app.Webhooks.Wait()

	mu.Lock()
	defer mu.Unlock()
	if hits != 0 {
		t.Fatalf("the internal listener was reached %d times", hits)
	}
	var success bool
	var response string
	if err := env.pool.QueryRow(ctx, `SELECT success, response_body FROM webhook_deliveries`).Scan(&success, &response); err != nil {
		t.Fatalf("expected one recorded delivery attempt: %v", err)
	}
	if success || !strings.Contains(response, "not a public address") {
		t.Fatalf("delivery should be recorded as blocked, got success=%v response=%q", success, response)
	}
}

// ─── 9. User vs business tokens ─────────────────────────────

func TestUserAndBusinessTokensAreNotInterchangeable(t *testing.T) {
	env := setupTestEnv(t)
	userToken, user := env.registerUser(t, "aud@example.com", "password123", "Aud")
	bizID, bizToken := env.createBusiness(t, userToken, "Carrier Co")

	// A business token is refused everywhere a user token is required.
	for _, route := range [][2]string{
		{"GET", "/api/v1/auth/me"},
		{"GET", "/api/v1/addresses"},
		{"GET", "/api/v1/shares"},
		{"GET", "/api/v1/businesses"},
		{"GET", "/api/v1/webhooks"},
		{"GET", "/api/v1/billing/usage"},
	} {
		w := env.request(route[0], route[1], nil, bizToken)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("business token on %s %s: expected 401, got %d", route[0], route[1], w.Code)
		}
	}
	w := env.request("POST", "/api/v1/addresses", homeAddress, bizToken)
	expectStatus(t, w, http.StatusUnauthorized, "business token creating an address")

	// A user token is refused everywhere a business token is required.
	for _, route := range [][2]string{
		{"POST", "/api/v1/labels/AP-AAAA-BBBB/scan"},
		{"POST", "/api/v1/labels/AP-AAAA-BBBB/delivered"},
		{"PATCH", "/api/v1/labels/AP-AAAA-BBBB"},
	} {
		w := env.request(route[0], route[1], map[string]string{"courier_id": "c1"}, userToken)
		if w.Code != http.StatusUnauthorized {
			t.Errorf("user token on %s %s: expected 401, got %d", route[0], route[1], w.Code)
		}
	}

	// Tokens signed with the right secret but the wrong shape are refused too.
	sign := func(claims jwt.MapClaims) string {
		claims["exp"] = time.Now().Add(time.Hour).Unix()
		s, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(testJWTSecret))
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	forged := map[string]string{
		"legacy user token (no audience)":     sign(jwt.MapClaims{"sub": user.ID}),
		"legacy business token (no audience)": sign(jwt.MapClaims{"sub": bizID, "type": "business"}),
		"business claims, user audience":      sign(jwt.MapClaims{"sub": bizID, "type": "business", "aud": "addrpass:user"}),
		"user claims, business audience":      sign(jwt.MapClaims{"sub": user.ID, "type": "user", "aud": "addrpass:business"}),
	}
	for name, tok := range forged {
		if w := env.request("GET", "/api/v1/auth/me", nil, tok); w.Code != http.StatusUnauthorized {
			t.Errorf("%s accepted as a user token (%d)", name, w.Code)
		}
		if w := env.request("POST", "/api/v1/labels/AP-AAAA-BBBB/scan", map[string]string{"courier_id": "c1"}, tok); w.Code != http.StatusUnauthorized {
			t.Errorf("%s accepted as a business token (%d)", name, w.Code)
		}
	}

	// Sanity: each token works where it belongs.
	expectStatus(t, env.request("GET", "/api/v1/auth/me", nil, userToken), http.StatusOK, "user token on /auth/me")
	w = env.request("POST", "/api/v1/labels/AP-AAAA-BBBB/scan", map[string]string{"courier_id": "c1"}, bizToken)
	expectStatus(t, w, http.StatusNotFound, "business token on scan of an unknown label")
}

// ─── Delivery flow ──────────────────────────────────────────
//
// person shares a token -> retailer stores only the token -> carrier reads
// only the zone and prints a label -> courier scans the label and sees the
// delivery address only inside the delivery window -> delivery expires the token.

type deliveryFixture struct {
	env           *testEnv
	ownerToken    string
	owner         model.User
	share         model.Share
	retailerID    string
	retailerToken string
	carrierID     string
	carrierToken  string
	otherID       string
	otherToken    string
}

func setupDelivery(t *testing.T, env *testEnv) *deliveryFixture {
	t.Helper()
	f := &deliveryFixture{env: env}
	f.ownerToken, f.owner = env.registerUser(t, "owner@example.com", "password123", "Owner")
	retailerUser, _ := env.registerUser(t, "retailer@example.com", "password123", "Retailer Admin")
	carrierUser, _ := env.registerUser(t, "carrier@example.com", "password123", "Carrier Admin")
	otherUser, _ := env.registerUser(t, "other@example.com", "password123", "Other Admin")
	f.retailerID, f.retailerToken = env.createBusiness(t, retailerUser, "ShopMart")
	f.carrierID, f.carrierToken = env.createBusiness(t, carrierUser, "SwiftParcel")
	f.otherID, f.otherToken = env.createBusiness(t, otherUser, "Nosy Logistics")

	addr := env.createAddress(t, f.ownerToken, homeAddress)
	f.share = env.createShare(t, f.ownerToken, model.CreateShareRequest{
		AddressID: addr.ID, AccessType: model.ShareAccessAuthenticated, Scope: model.ScopeFull,
	})

	// The person shares the token with the retailer: delivery scope, and the
	// right to hand a parcel to a carrier.
	w := env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: f.share.ID, ToBusinessID: f.retailerID, Scope: model.ScopeDelivery, ScanScope: model.ScopeDelivery,
	}, f.ownerToken)
	expectStatus(t, w, http.StatusCreated, "owner delegates to retailer")

	// The retailer, holding only the token, hands the parcel to the carrier:
	// zone for routing, delivery address for the courier's scan.
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareToken: f.share.Token, ToBusinessID: f.carrierID, Scope: model.ScopeZone, ScanScope: model.ScopeDelivery,
		Note: "order #1001",
	}, f.retailerToken)
	expectStatus(t, w, http.StatusCreated, "retailer delegates to carrier")
	var d model.Delegation
	decode(t, w, &d)
	if d.FromBusinessID != f.retailerID || d.Scope != model.ScopeZone || d.ScanScope != model.ScopeDelivery {
		t.Fatalf("unexpected carrier delegation: %+v", d)
	}
	return f
}

// createLabel has the carrier print a label whose window opens `opensIn` from now and lasts an hour.
func (f *deliveryFixture) createLabel(t *testing.T, opensIn time.Duration) model.Label {
	t.Helper()
	start := time.Now().Add(opensIn)
	end := start.Add(time.Hour)
	w := f.env.request("POST", "/api/v1/labels", model.CreateLabelRequest{
		ShareToken: f.share.Token, WindowStart: &start, WindowEnd: &end,
	}, f.carrierToken)
	expectStatus(t, w, http.StatusCreated, "carrier creates label")
	var resp model.LabelResponse
	decode(t, w, &resp)
	if strings.Contains(w.Body.String(), f.share.Token) {
		t.Fatalf("label response exposes the share token: %s", w.Body.String())
	}
	return resp.Label
}

func (f *deliveryFixture) scan(reference, businessToken, courier string) *httptest.ResponseRecorder {
	return f.env.request("POST", "/api/v1/labels/"+reference+"/scan", model.ScanLabelRequest{CourierID: courier}, businessToken)
}

func (f *deliveryFixture) setWindow(t *testing.T, reference string, start, end time.Time) {
	t.Helper()
	w := f.env.request("PATCH", "/api/v1/labels/"+reference, model.UpdateLabelRequest{WindowStart: &start, WindowEnd: &end}, f.carrierToken)
	expectStatus(t, w, http.StatusOK, "carrier sets window")
}

func findLog(logs []model.AccessLog, event, outcome, reason string) *model.AccessLog {
	for i := range logs {
		if logs[i].Event == event && logs[i].Outcome == outcome && logs[i].Reason == reason {
			return &logs[i]
		}
	}
	return nil
}

func TestDeliveryFlow(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)
	resolvePath := "/api/v1/resolve/" + f.share.Token

	// The bare token is worthless without business credentials.
	expectStatus(t, env.request("GET", resolvePath, nil, ""), http.StatusUnauthorized, "anonymous resolve")
	expectStatus(t, env.request("GET", resolvePath, nil, f.otherToken), http.StatusForbidden, "unrelated business resolve")

	// Retailer: delivery scope (street, no phone).
	w := env.request("GET", resolvePath, nil, f.retailerToken)
	expectStatus(t, w, http.StatusOK, "retailer resolve")
	var res model.ResolveResponse
	decode(t, w, &res)
	if res.Scope != "delivery" || res.Address.Line1 != "12 Vault Street" || res.Address.Phone != "" {
		t.Fatalf("retailer should get the delivery scope, got %+v", res)
	}

	// Carrier: zone only through normal resolve — no street, no name, no phone.
	w = env.request("GET", resolvePath, nil, f.carrierToken)
	expectStatus(t, w, http.StatusOK, "carrier resolve")
	res = model.ResolveResponse{}
	decode(t, w, &res)
	if res.Scope != "zone" || res.Address.City != "Berlin" || res.Address.PostCode != "10115" {
		t.Fatalf("carrier should get the zone, got %+v", res)
	}
	if res.Address.Line1 != "" || res.Address.Line2 != "" || res.Address.Recipient != "" || res.Address.Phone != "" {
		t.Fatalf("carrier resolve leaked personal fields: %+v", res.Address)
	}
	for _, secret := range []string{"Vault Street", "Ada Lovelace", "+49301234567", "Flat 3"} {
		if strings.Contains(w.Body.String(), secret) {
			t.Fatalf("carrier resolve body contains %q", secret)
		}
	}

	// The carrier prints a label for tomorrow: reference + zone, no personal data.
	label := f.createLabel(t, 24*time.Hour)
	if label.ZoneCode != "DE-BER-101" || label.ReferenceCode == "" || label.BusinessID != f.carrierID {
		t.Fatalf("unexpected label: %+v", label)
	}
	if label.WindowStart == nil || label.WindowEnd == nil || label.DeliveredAt != nil {
		t.Fatalf("label should carry its window and not be delivered: %+v", label)
	}
	w = env.request("GET", "/api/v1/labels/"+label.ReferenceCode+"/image", nil, "")
	expectStatus(t, w, http.StatusOK, "label image")

	// Scan before the window opens: refused, and the owner sees the attempt.
	w = f.scan(label.ReferenceCode, f.carrierToken, "courier-17")
	expectStatus(t, w, http.StatusForbidden, "scan before window")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("refused scan returned the address")
	}

	// A different business cannot scan the carrier's label, even inside the window.
	f.setWindow(t, label.ReferenceCode, time.Now().Add(-time.Minute), time.Now().Add(time.Hour))
	expectStatus(t, f.scan(label.ReferenceCode, f.otherToken, "intruder-1"), http.StatusForbidden, "scan by a different business")
	expectStatus(t, f.scan(label.ReferenceCode, f.retailerToken, "retail-1"), http.StatusForbidden, "scan by the retailer")

	// Inside the window the carrier's courier gets the delivery address — and no phone.
	w = f.scan(label.ReferenceCode, f.carrierToken, "courier-17")
	expectStatus(t, w, http.StatusOK, "scan inside window")
	var scanned model.ScanLabelResponse
	decode(t, w, &scanned)
	if scanned.Scope != "delivery" || scanned.Address.Line1 != "12 Vault Street" || scanned.Address.Recipient != "Ada Lovelace" ||
		scanned.Address.City != "Berlin" || scanned.Reference != label.ReferenceCode {
		t.Fatalf("scan should return the delivery address, got %+v", scanned)
	}
	if scanned.Address.Phone != "" || strings.Contains(w.Body.String(), "+49301234567") {
		t.Fatalf("delivery-scope scan leaked the phone: %s", w.Body.String())
	}

	// The scan did not widen what normal resolve gives the carrier.
	w = env.request("GET", resolvePath, nil, f.carrierToken)
	expectStatus(t, w, http.StatusOK, "carrier resolve after scan")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("carrier resolve returned the street after a scan")
	}

	// Delivered: the label is closed and the share expires.
	expectStatus(t, env.request("POST", "/api/v1/labels/"+label.ReferenceCode+"/delivered", nil, f.otherToken),
		http.StatusForbidden, "delivered by a different business")
	w = env.request("POST", "/api/v1/labels/"+label.ReferenceCode+"/delivered", model.DeliveredLabelRequest{CourierID: "courier-17"}, f.carrierToken)
	expectStatus(t, w, http.StatusOK, "delivered")
	var delivered model.LabelResponse
	decode(t, w, &delivered)
	if delivered.Label.DeliveredAt == nil {
		t.Fatalf("delivered_at not set: %+v", delivered.Label)
	}
	// Idempotent for retries.
	expectStatus(t, env.request("POST", "/api/v1/labels/"+label.ReferenceCode+"/delivered", nil, f.carrierToken), http.StatusOK, "delivered twice")

	// After delivery nothing resolves any more: not the scan, not the retailer's token, not the carrier's delegation.
	w = f.scan(label.ReferenceCode, f.carrierToken, "courier-17")
	expectStatus(t, w, http.StatusGone, "scan after delivered")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("scan after delivery returned the address")
	}
	expectStatus(t, env.request("GET", resolvePath, nil, f.retailerToken), http.StatusGone, "retailer resolve after delivered")
	expectStatus(t, env.request("GET", resolvePath, nil, f.carrierToken), http.StatusGone, "carrier resolve after delivered")
	expectStatus(t, env.request("PATCH", "/api/v1/labels/"+label.ReferenceCode, model.UpdateLabelRequest{
		WindowStart: ptrTime(time.Now().Add(-time.Minute)), WindowEnd: ptrTime(time.Now().Add(time.Hour)),
	}, f.carrierToken), http.StatusGone, "reopen window after delivered")
	// A fresh label on the expired share is refused too.
	w = env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareToken: f.share.Token}, f.carrierToken)
	expectStatus(t, w, http.StatusGone, "new label after delivered")

	// The owner's access log tells the whole story: who, when, which party, outcome.
	logs := env.accessLogs(t, f.ownerToken, f.share.ID)
	type want struct {
		event, outcome, reason, business, courier string
	}
	for _, x := range []want{
		{"resolve", "allowed", "", "ShopMart", ""},
		{"resolve", "allowed", "", "SwiftParcel", ""},
		{"scan", "refused", "window_not_open", "SwiftParcel", "courier-17"},
		{"scan", "refused", "wrong_business", "Nosy Logistics", "intruder-1"},
		{"scan", "refused", "wrong_business", "ShopMart", "retail-1"},
		{"scan", "allowed", "", "SwiftParcel", "courier-17"},
		{"delivered", "allowed", "", "SwiftParcel", "courier-17"},
		{"scan", "refused", "already_delivered", "SwiftParcel", "courier-17"},
	} {
		found := false
		for _, l := range logs {
			if l.Event == x.event && l.Outcome == x.outcome && l.Reason == x.reason && l.BusinessName == x.business && l.CourierID == x.courier {
				found = true
				if l.AccessAt.IsZero() || l.BusinessID == "" {
					t.Fatalf("log entry misses who/when: %+v", l)
				}
				if x.event != "resolve" && l.LabelReference != label.ReferenceCode {
					t.Fatalf("log entry misses the label reference: %+v", l)
				}
			}
		}
		if !found {
			t.Fatalf("owner's access log is missing %+v; got %+v", x, logs)
		}
	}
	if n := len(logs); n != 9 { // 3 resolves (retailer, carrier x2) + 5 scans + delivered
		t.Fatalf("expected 9 log entries, got %d: %+v", n, logs)
	}
	// Refused attempts consumed nothing: 3 resolves + 1 allowed scan.
	if n := env.queryInt(t, `SELECT access_count FROM shares WHERE id = $1`, f.share.ID); n != 4 {
		t.Fatalf("share access_count = %d, want 4", n)
	}
	if n := env.queryInt(t, `SELECT resolutions FROM usage_records WHERE user_id = $1`, f.owner.ID); n != 4 {
		t.Fatalf("usage counter = %d, want 4", n)
	}
}

func ptrTime(t time.Time) *time.Time { return &t }

func TestScanRefusedAfterOwnerRevokes(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)
	label := f.createLabel(t, -time.Minute) // window already open

	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "c-1"), http.StatusOK, "scan before revoke")

	// The owner revokes the share: the next scan is refused although the window is open.
	expectStatus(t, env.request("PATCH", "/api/v1/shares/"+f.share.ID+"/revoke", nil, f.ownerToken), http.StatusOK, "revoke share")
	w := f.scan(label.ReferenceCode, f.carrierToken, "c-1")
	expectStatus(t, w, http.StatusGone, "scan after owner revoked the share")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("scan after revoke returned the address")
	}
	logs := env.accessLogs(t, f.ownerToken, f.share.ID)
	if l := findLog(logs, "scan", "refused", "share_revoked"); l == nil || l.CourierID != "c-1" || l.BusinessName != "SwiftParcel" {
		t.Fatalf("refused scan not in the owner's log: %+v", logs)
	}
}

func TestScanRefusedAfterDelegationRevoked(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)
	label := f.createLabel(t, -time.Minute)

	// The owner revokes only the carrier's delegation; the retailer keeps working.
	w := env.request("GET", "/api/v1/shares/"+f.share.ID+"/delegations", nil, f.ownerToken)
	expectStatus(t, w, http.StatusOK, "list delegations")
	var delegations []model.Delegation
	decode(t, w, &delegations)
	revoked := false
	for _, d := range delegations {
		if d.ToBusinessID == f.carrierID {
			expectStatus(t, env.request("PATCH", "/api/v1/delegations/"+d.ID+"/revoke", nil, f.ownerToken), http.StatusOK, "revoke delegation")
			revoked = true
		}
	}
	if !revoked {
		t.Fatal("carrier delegation not listed for the owner")
	}

	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "c-2"), http.StatusForbidden, "scan after delegation revoked")
	expectStatus(t, env.request("GET", "/api/v1/resolve/"+f.share.Token, nil, f.carrierToken), http.StatusForbidden, "carrier resolve after delegation revoked")
	expectStatus(t, env.request("POST", "/api/v1/labels/"+label.ReferenceCode+"/delivered", nil, f.carrierToken), http.StatusForbidden, "delivered after delegation revoked")
	expectStatus(t, env.request("GET", "/api/v1/resolve/"+f.share.Token, nil, f.retailerToken), http.StatusOK, "retailer resolve still works")

	if l := findLog(env.accessLogs(t, f.ownerToken, f.share.ID), "scan", "refused", "not_delegated"); l == nil {
		t.Fatal("refused scan not logged")
	}
}

func TestScanWindowAndGrantRules(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)

	// courier_id is mandatory.
	label := f.createLabel(t, -time.Minute)
	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "  "), http.StatusBadRequest, "scan without courier_id")
	expectStatus(t, f.scan("AP-NOPE-NOPE", f.carrierToken, "c"), http.StatusNotFound, "scan of unknown label")

	// A label without a window cannot be scanned.
	w := env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareToken: f.share.Token}, f.carrierToken)
	expectStatus(t, w, http.StatusCreated, "label without window")
	var noWindow model.LabelResponse
	decode(t, w, &noWindow)
	expectStatus(t, f.scan(noWindow.Label.ReferenceCode, f.carrierToken, "c"), http.StatusConflict, "scan without window")

	// After the window closed the address is out of reach again.
	env.pool.Exec(context.Background(),
		`UPDATE labels SET window_start = NOW() - INTERVAL '2 hours', window_end = NOW() - INTERVAL '1 hour' WHERE id = $1`, label.ID)
	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "c"), http.StatusForbidden, "scan after window closed")

	logs := env.accessLogs(t, f.ownerToken, f.share.ID)
	for _, reason := range []string{"window_not_set", "window_closed"} {
		if findLog(logs, "scan", "refused", reason) == nil {
			t.Fatalf("missing refused scan %q in %+v", reason, logs)
		}
	}

	// Window validation: ordered, not in the past, at most 72 hours, both ends.
	now := time.Now()
	for name, win := range map[string][2]time.Time{
		"reversed":  {now.Add(2 * time.Hour), now.Add(time.Hour)},
		"past":      {now.Add(-3 * time.Hour), now.Add(-2 * time.Hour)},
		"too long":  {now, now.Add(73 * time.Hour)},
		"zero size": {now.Add(time.Hour), now.Add(time.Hour)},
	} {
		w := env.request("PATCH", "/api/v1/labels/"+label.ReferenceCode, model.UpdateLabelRequest{WindowStart: &win[0], WindowEnd: &win[1]}, f.carrierToken)
		expectStatus(t, w, http.StatusBadRequest, "window "+name)
	}
	w = env.request("PATCH", "/api/v1/labels/"+label.ReferenceCode, map[string]interface{}{"window_start": now}, f.carrierToken)
	expectStatus(t, w, http.StatusBadRequest, "window with one end")
	w = env.request("PATCH", "/api/v1/labels/"+label.ReferenceCode, model.UpdateLabelRequest{WindowStart: ptrTime(now), WindowEnd: ptrTime(now.Add(time.Hour))}, f.otherToken)
	expectStatus(t, w, http.StatusForbidden, "window set by a different business")

	// A delegation without scan_scope allows resolve but never a scan.
	expectStatus(t, env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: f.share.ID, ToBusinessID: f.otherID, Scope: model.ScopeZone,
	}, f.ownerToken), http.StatusCreated, "zone-only delegation")
	start, end := now.Add(-time.Minute), now.Add(time.Hour)
	w = env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareToken: f.share.Token, WindowStart: &start, WindowEnd: &end}, f.otherToken)
	expectStatus(t, w, http.StatusCreated, "label by zone-only business")
	var zoneOnly model.LabelResponse
	decode(t, w, &zoneOnly)
	w = f.scan(zoneOnly.Label.ReferenceCode, f.otherToken, "c")
	expectStatus(t, w, http.StatusForbidden, "scan without scan grant")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("scan without grant returned the address")
	}
	if findLog(env.accessLogs(t, f.ownerToken, f.share.ID), "scan", "refused", "scan_not_granted") == nil {
		t.Fatal("refused scan (no grant) not logged")
	}
}

func TestScanCountsAgainstResolutionLimit(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)
	label := f.createLabel(t, -time.Minute)
	ctx := context.Background()

	if _, err := env.pool.Exec(ctx,
		`INSERT INTO usage_records (user_id, month, resolutions) VALUES ($1, $2, 249)`, f.owner.ID, service.CurrentMonth()); err != nil {
		t.Fatal(err)
	}
	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "c"), http.StatusOK, "scan at 249/250")
	w := f.scan(label.ReferenceCode, f.carrierToken, "c")
	expectStatus(t, w, http.StatusPaymentRequired, "scan over the limit")
	if strings.Contains(w.Body.String(), "Vault Street") {
		t.Fatal("scan over the limit returned the address")
	}
	if n := env.queryInt(t, `SELECT resolutions FROM usage_records WHERE user_id = $1`, f.owner.ID); n != 250 {
		t.Fatalf("usage counter = %d, want 250", n)
	}
	if n := env.queryInt(t, `SELECT access_count FROM shares WHERE id = $1`, f.share.ID); n != 1 {
		t.Fatalf("share access_count = %d, want 1", n)
	}
	if findLog(env.accessLogs(t, f.ownerToken, f.share.ID), "scan", "refused", "resolution_limit_reached") == nil {
		t.Fatal("refused scan (limit) not logged")
	}
}

func TestDelegationAndLabelAuthorization(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)
	addrID := f.share.AddressID

	// Scan grants only exist on shares that require authentication; on a public
	// share the token alone would already reveal the address.
	public := env.createShare(t, f.ownerToken, model.CreateShareRequest{AddressID: addrID, Scope: model.ScopeFull})
	w := env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: public.ID, ToBusinessID: f.carrierID, Scope: model.ScopeZone, ScanScope: model.ScopeDelivery,
	}, f.ownerToken)
	expectStatus(t, w, http.StatusBadRequest, "scan_scope on a public share")

	// Nobody passes on more than they hold.
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareToken: f.share.Token, ToBusinessID: f.otherID, Scope: model.ScopeFull,
	}, f.retailerToken)
	expectStatus(t, w, http.StatusBadRequest, "retailer delegating above its scope")
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareToken: f.share.Token, ToBusinessID: f.otherID, Scope: model.ScopeVerify, ScanScope: model.ScopeFull,
	}, f.retailerToken)
	expectStatus(t, w, http.StatusBadRequest, "retailer delegating a scan scope above its own")
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareToken: f.share.Token, ToBusinessID: f.carrierID, Scope: model.ScopeZone,
	}, f.otherToken)
	expectStatus(t, w, http.StatusForbidden, "business without a grant delegating")
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: f.share.ID, ToBusinessID: "00000000-0000-0000-0000-000000000000", Scope: model.ScopeZone,
	}, f.ownerToken)
	expectStatus(t, w, http.StatusNotFound, "delegating to an unknown business")

	// Labels: only the owner or a business with a grant.
	strangerToken, _ := env.registerUser(t, "stranger@example.com", "password123", "Stranger")
	expectStatus(t, env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareID: f.share.ID}, strangerToken),
		http.StatusNotFound, "label for someone else's share")
	expectStatus(t, env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareToken: f.share.Token}, f.otherToken),
		http.StatusForbidden, "label by a business without a grant")
	w = env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareID: f.share.ID}, f.ownerToken)
	expectStatus(t, w, http.StatusCreated, "label by the owner")
	var ownerLabel model.LabelResponse
	decode(t, w, &ownerLabel)
	// An owner-made label belongs to no business, so nobody can scan it.
	expectStatus(t, f.scan(ownerLabel.Label.ReferenceCode, f.carrierToken, "c"), http.StatusForbidden, "scan of an owner-made label")
	if !strings.HasSuffix(ownerLabel.QRCodeURL, "/api/v1/labels/"+ownerLabel.Label.ReferenceCode+"/image") {
		t.Fatalf("qr_code_url should be the label image, got %s", ownerLabel.QRCodeURL)
	}

	// An API key limited to "zone" cannot be used to pull more through a wider grant.
	carrierUser, _ := env.registerUser(t, "carrier2@example.com", "password123", "Carrier 2")
	zoneBizID, zoneBizToken := env.createBusiness(t, carrierUser, "ZoneOnly Key", "zone")
	expectStatus(t, env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: f.share.ID, ToBusinessID: zoneBizID, Scope: model.ScopeFull, ScanScope: model.ScopeFull,
	}, f.ownerToken), http.StatusCreated, "full delegation to a business")
	w = env.request("GET", "/api/v1/resolve/"+f.share.Token, nil, zoneBizToken)
	expectStatus(t, w, http.StatusOK, "resolve with zone-limited key")
	if strings.Contains(w.Body.String(), "Vault Street") || !strings.Contains(w.Body.String(), `"scope":"zone"`) {
		t.Fatalf("zone-limited API key got more than the zone: %s", w.Body.String())
	}
}

func TestDeliveryWebhooks(t *testing.T) {
	type received struct {
		Event string                 `json:"event"`
		Data  map[string]interface{} `json:"data"`
	}
	var mu sync.Mutex
	var events []received
	var signatures []string
	sink := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var e received
		json.NewDecoder(r.Body).Decode(&e)
		mu.Lock()
		events = append(events, e)
		signatures = append(signatures, r.Header.Get("X-AddrPass-Signature"))
		mu.Unlock()
	}))
	defer sink.Close()

	// The SSRF guard is relaxed here only so the test can deliver to a local listener.
	env := setupTestEnvWith(t, router.Options{
		Webhooks: &service.WebhookOptions{AllowInsecureHTTP: true, AllowPrivateNetworks: true},
	})
	f := setupDelivery(t, env)
	w := env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{URL: sink.URL, Events: []string{"scan", "delivered"}}, f.ownerToken)
	expectStatus(t, w, http.StatusCreated, "create webhook")

	label := f.createLabel(t, time.Hour)
	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "courier-9"), http.StatusForbidden, "early scan")
	f.setWindow(t, label.ReferenceCode, time.Now().Add(-time.Minute), time.Now().Add(time.Hour))
	expectStatus(t, f.scan(label.ReferenceCode, f.carrierToken, "courier-9"), http.StatusOK, "scan")
	expectStatus(t, env.request("POST", "/api/v1/labels/"+label.ReferenceCode+"/delivered", model.DeliveredLabelRequest{CourierID: "courier-9"}, f.carrierToken),
		http.StatusOK, "delivered")
	env.app.Webhooks.Wait()

	mu.Lock()
	defer mu.Unlock()
	seen := map[string]int{}
	for i, e := range events {
		key := e.Event
		if e.Event == "scan" {
			key = fmt.Sprintf("scan:%v", e.Data["outcome"])
		}
		seen[key]++
		if e.Data["label_reference"] != label.ReferenceCode || e.Data["courier_id"] != "courier-9" || e.Data["business_name"] != "SwiftParcel" {
			t.Fatalf("webhook payload misses delivery details: %+v", e)
		}
		if !strings.HasPrefix(signatures[i], "sha256=") {
			t.Fatalf("webhook not signed: %q", signatures[i])
		}
		if body, _ := json.Marshal(e.Data); strings.Contains(string(body), "Vault Street") {
			t.Fatalf("webhook payload contains the address: %s", body)
		}
	}
	if seen["scan:refused"] != 1 || seen["scan:allowed"] != 1 || seen["delivered"] != 1 || len(events) != 3 {
		t.Fatalf("expected one refused scan, one allowed scan and one delivered event, got %v", seen)
	}
}

// ─── Email verification and password reset ──────────────────

func TestEmailVerificationGatesTheVault(t *testing.T) {
	env := setupTestEnv(t)

	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{Email: "sy8304906@gimailcom", Password: "password123"}, "")
	expectStatus(t, w, http.StatusBadRequest, "register with an undeliverable address")

	w = env.request("POST", "/api/v1/auth/register", model.RegisterRequest{Email: " New@Example.com ", Password: "password123", Name: "New"}, "")
	expectStatus(t, w, http.StatusCreated, "register")
	var reg model.AuthResponse
	decode(t, w, &reg)
	if reg.User.Email != "new@example.com" || reg.User.EmailVerified {
		t.Fatalf("unexpected new user: %+v", reg.User)
	}
	if env.mail.count("new@example.com") != 1 {
		t.Fatal("no verification mail sent")
	}

	addr := model.CreateAddressRequest{Label: "Home", Line1: "1 Main St", City: "Berlin", PostCode: "10115", Country: "DE"}
	w = env.request("POST", "/api/v1/addresses", addr, reg.Token)
	expectStatus(t, w, http.StatusForbidden, "store an address before verifying")
	if !strings.Contains(w.Body.String(), "email_not_verified") {
		t.Fatalf("unexpected body: %s", w.Body.String())
	}
	w = env.request("GET", "/api/v1/auth/me", nil, reg.Token)
	expectStatus(t, w, http.StatusOK, "me before verifying")

	// A new code cannot be requested straight away.
	w = env.request("POST", "/api/v1/auth/resend-verification", nil, reg.Token)
	expectStatus(t, w, http.StatusTooManyRequests, "resend inside the cooldown")

	code := env.mail.lastCode(t, "new@example.com")
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	w = env.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: wrong}, reg.Token)
	expectStatus(t, w, http.StatusBadRequest, "wrong code")
	w = env.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: code}, reg.Token)
	expectStatus(t, w, http.StatusOK, "right code")
	w = env.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: code}, reg.Token)
	expectStatus(t, w, http.StatusBadRequest, "code used twice")

	w = env.request("POST", "/api/v1/addresses", addr, reg.Token)
	expectStatus(t, w, http.StatusCreated, "store an address after verifying")

	// The code is not stored in the clear.
	if n := env.queryInt(t, `SELECT COUNT(*) FROM email_codes WHERE code_hash LIKE '%' || $1 || '%'`, code); n != 0 {
		t.Fatal("code stored in the clear")
	}
}

func TestVerificationCodeDiesAfterFiveWrongGuesses(t *testing.T) {
	env := setupTestEnv(t)
	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{Email: "guess@example.com", Password: "password123"}, "")
	expectStatus(t, w, http.StatusCreated, "register")
	var reg model.AuthResponse
	decode(t, w, &reg)
	code := env.mail.lastCode(t, "guess@example.com")
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	for i := 0; i < 5; i++ {
		w = env.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: wrong}, reg.Token)
		expectStatus(t, w, http.StatusBadRequest, "wrong guess")
	}
	w = env.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: code}, reg.Token)
	expectStatus(t, w, http.StatusBadRequest, "right code after five wrong guesses")
}

func TestPasswordReset(t *testing.T) {
	env := setupTestEnv(t)
	env.registerUser(t, "reset@example.com", "password123", "Reset")
	before := env.mail.count("reset@example.com")

	// Unknown addresses get the same answer and no mail.
	w := env.request("POST", "/api/v1/auth/forgot-password", model.ForgotPasswordRequest{Email: "nobody@example.com"}, "")
	expectStatus(t, w, http.StatusOK, "forgot password for an unknown address")
	if env.mail.count("nobody@example.com") != 0 {
		t.Fatal("mail sent to an address without an account")
	}

	w = env.request("POST", "/api/v1/auth/forgot-password", model.ForgotPasswordRequest{Email: "Reset@Example.com"}, "")
	expectStatus(t, w, http.StatusOK, "forgot password")
	if env.mail.count("reset@example.com") != before+1 {
		t.Fatal("no reset mail sent")
	}
	code := env.mail.lastCode(t, "reset@example.com")

	w = env.request("POST", "/api/v1/auth/reset-password", model.ResetPasswordRequest{Email: "reset@example.com", Code: code, Password: "short"}, "")
	expectStatus(t, w, http.StatusBadRequest, "reset with a short password")
	w = env.request("POST", "/api/v1/auth/reset-password", model.ResetPasswordRequest{Email: "nobody@example.com", Code: code, Password: "newpassword1"}, "")
	expectStatus(t, w, http.StatusBadRequest, "reset for an unknown address")
	w = env.request("POST", "/api/v1/auth/reset-password", model.ResetPasswordRequest{Email: "reset@example.com", Code: code, Password: "newpassword1"}, "")
	expectStatus(t, w, http.StatusOK, "reset")
	w = env.request("POST", "/api/v1/auth/reset-password", model.ResetPasswordRequest{Email: "reset@example.com", Code: code, Password: "another-pass1"}, "")
	expectStatus(t, w, http.StatusBadRequest, "reset code used twice")

	w = env.request("POST", "/api/v1/auth/login", model.LoginRequest{Email: "reset@example.com", Password: "password123"}, "")
	expectStatus(t, w, http.StatusUnauthorized, "login with the old password")
	w = env.request("POST", "/api/v1/auth/login", model.LoginRequest{Email: "reset@example.com", Password: "newpassword1"}, "")
	expectStatus(t, w, http.StatusOK, "login with the new password")
}

func TestRegisterSurvivesMailFailureAndPurge(t *testing.T) {
	env := setupTestEnv(t)
	env.mail.fail = true
	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{Email: "late@example.com", Password: "password123"}, "")
	expectStatus(t, w, http.StatusCreated, "register while mail is down")
	var reg model.AuthResponse
	decode(t, w, &reg)
	env.mail.fail = false

	ctx := context.Background()
	// Step past the resend cooldown, then ask again.
	if _, err := env.pool.Exec(ctx, `UPDATE email_codes SET created_at = created_at - INTERVAL '2 minutes'`); err != nil {
		t.Fatal(err)
	}
	w = env.request("POST", "/api/v1/auth/resend-verification", nil, reg.Token)
	expectStatus(t, w, http.StatusOK, "resend")
	if env.mail.count("late@example.com") != 1 {
		t.Fatal("resend did not mail a code")
	}

	verifiedToken, _ := env.registerUser(t, "kept@example.com", "password123", "Kept")
	if _, err := env.pool.Exec(ctx, `UPDATE users SET created_at = created_at - INTERVAL '8 days'`); err != nil {
		t.Fatal(err)
	}
	n, err := env.app.Auth.PurgeUnverified(ctx)
	if err != nil || n != 1 {
		t.Fatalf("purge removed %d accounts, err=%v; want 1", n, err)
	}
	w = env.request("GET", "/api/v1/auth/me", nil, verifiedToken)
	expectStatus(t, w, http.StatusOK, "verified account after purge")
	w = env.request("POST", "/api/v1/auth/verify-email", model.VerifyEmailRequest{Code: "123456"}, reg.Token)
	if w.Code == http.StatusOK {
		t.Fatal("purged account could still verify")
	}
}

// ─── Dashboard endpoints ────────────────────────────────────

// setPlan puts a user on a plan directly, as the billing webhook would.
func (e *testEnv) setPlan(t *testing.T, userID, plan string) {
	t.Helper()
	tag, err := e.pool.Exec(context.Background(), `UPDATE users SET plan = $2 WHERE id = $1`, userID, plan)
	if err != nil || tag.RowsAffected() != 1 {
		t.Fatalf("set plan %s for %s: %v", plan, userID, err)
	}
}

func (e *testEnv) exec(t *testing.T, sql string, args ...interface{}) {
	t.Helper()
	if _, err := e.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("exec %q: %v", sql, err)
	}
}

func expectError(t *testing.T, w *httptest.ResponseRecorder, status int, message, what string) {
	t.Helper()
	expectStatus(t, w, status, what)
	var body struct {
		Error string `json:"error"`
	}
	decode(t, w, &body)
	if body.Error != message {
		t.Fatalf("%s: expected error %q, got %q", what, message, body.Error)
	}
}

func expectEmptyList(t *testing.T, w *httptest.ResponseRecorder, what string) {
	t.Helper()
	expectStatus(t, w, http.StatusOK, what)
	if got := strings.TrimSpace(w.Body.String()); got != "[]" {
		t.Fatalf("%s: expected [], got %s", what, got)
	}
}

type oauthFixture struct {
	businessID string
	app        model.OAuthApp
	secret     string
}

const oauthCallback = "https://shop.example.com/callback"

func (e *testEnv) createOAuthApp(t *testing.T, userToken, businessID, name string) oauthFixture {
	t.Helper()
	w := e.request("POST", "/api/v1/businesses/"+businessID+"/oauth-apps", model.CreateOAuthAppRequest{
		Name: name, RedirectURIs: []string{oauthCallback},
	}, userToken)
	expectStatus(t, w, http.StatusCreated, "create oauth app")
	var resp model.CreateOAuthAppResponse
	decode(t, w, &resp)
	return oauthFixture{businessID: businessID, app: resp.App, secret: resp.ClientSecret}
}

func (e *testEnv) consent(userToken, clientID, addressID string) *httptest.ResponseRecorder {
	return e.request("POST", "/api/v1/oauth/consent", model.ConsentRequest{
		ClientID: clientID, RedirectURI: oauthCallback, Scope: "delivery", AddressID: addressID,
	}, userToken)
}

func (e *testEnv) consentCode(t *testing.T, userToken, clientID, addressID string) string {
	t.Helper()
	w := e.consent(userToken, clientID, addressID)
	expectStatus(t, w, http.StatusOK, "consent")
	var resp struct {
		Code string `json:"code"`
	}
	decode(t, w, &resp)
	return resp.Code
}

func (e *testEnv) exchange(code, clientID, secret string) *httptest.ResponseRecorder {
	return e.request("POST", "/api/v1/oauth/token", model.TokenExchangeRequest{
		GrantType: "authorization_code", Code: code, ClientID: clientID, ClientSecret: secret, RedirectURI: oauthCallback,
	}, "")
}

func TestActivityFeed(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "activity@example.com", "password123", "Activity")
	otherToken, _ := env.registerUser(t, "activity-other@example.com", "password123", "Other")

	expectEmptyList(t, env.request("GET", "/api/v1/activity", nil, token), "activity before any access")

	home := env.createAddress(t, token, homeAddress)
	office := env.createAddress(t, token, model.CreateAddressRequest{Label: "Office", Line1: "1 Work Road", City: "Hamburg", PostCode: "20095", Country: "DE"})
	first := env.createShare(t, token, model.CreateShareRequest{AddressID: home.ID})
	second := env.createShare(t, token, model.CreateShareRequest{AddressID: office.ID})

	// Somebody else's share must never show up in the caller's feed.
	otherAddr := env.createAddress(t, otherToken, homeAddress)
	otherShare := env.createShare(t, otherToken, model.CreateShareRequest{AddressID: otherAddr.ID})
	expectStatus(t, env.request("GET", "/api/v1/resolve/"+otherShare.Token, nil, ""), http.StatusOK, "resolve other share")

	for _, sh := range []model.Share{first, second, first} {
		expectStatus(t, env.request("GET", "/api/v1/resolve/"+sh.Token, nil, ""), http.StatusOK, "resolve")
		time.Sleep(5 * time.Millisecond)
	}

	w := env.request("GET", "/api/v1/activity", nil, token)
	expectStatus(t, w, http.StatusOK, "activity")
	var entries []model.ActivityEntry
	decode(t, w, &entries)
	if len(entries) != 3 {
		t.Fatalf("expected 3 entries, got %d: %s", len(entries), w.Body.String())
	}
	wantShares := []string{first.ID, second.ID, first.ID}
	wantAddrs := []string{home.ID, office.ID, home.ID}
	for i, e := range entries {
		if e.ShareID != wantShares[i] || e.AddressID != wantAddrs[i] {
			t.Fatalf("entry %d: expected share %s address %s, got %+v", i, wantShares[i], wantAddrs[i], e)
		}
		if e.ID == "" || e.Event != model.AccessEventResolve || e.Outcome != model.OutcomeAllowed || e.AccessAt.IsZero() {
			t.Fatalf("entry %d misses access log fields: %+v", i, e)
		}
		if i > 0 && e.AccessAt.After(entries[i-1].AccessAt) {
			t.Fatalf("entries are not newest first")
		}
	}
	var raw []map[string]interface{}
	decode(t, w, &raw)
	if _, ok := raw[0]["address_id"]; !ok {
		t.Fatalf("activity entry has no address_id: %v", raw[0])
	}

	w = env.request("GET", "/api/v1/activity?limit=2", nil, token)
	decode(t, w, &entries)
	if len(entries) != 2 || entries[1].ShareID != second.ID {
		t.Fatalf("limit=2: got %d entries", len(entries))
	}
	// Out-of-range limits fall back to the default or the cap instead of failing.
	for _, q := range []string{"0", "-3", "abc", "100000"} {
		w = env.request("GET", "/api/v1/activity?limit="+q, nil, token)
		expectStatus(t, w, http.StatusOK, "activity limit="+q)
		decode(t, w, &entries)
		if len(entries) != 3 {
			t.Fatalf("limit=%s: expected 3 entries, got %d", q, len(entries))
		}
	}

	w = env.request("GET", "/api/v1/activity", nil, otherToken)
	decode(t, w, &entries)
	if len(entries) != 1 || entries[0].ShareID != otherShare.ID {
		t.Fatalf("other user should see only their own entry, got %+v", entries)
	}
	expectStatus(t, env.request("GET", "/api/v1/activity", nil, ""), http.StatusUnauthorized, "activity without token")
}

func TestUpdateProfileAndChangePassword(t *testing.T) {
	env := setupTestEnv(t)

	// Both endpoints work before the email is verified.
	w := env.request("POST", "/api/v1/auth/register", model.RegisterRequest{Email: "profile@example.com", Password: "password123", Name: "Before"}, "")
	expectStatus(t, w, http.StatusCreated, "register")
	var reg model.AuthResponse
	decode(t, w, &reg)
	token := reg.Token

	w = env.request("PATCH", "/api/v1/auth/me", map[string]string{"name": "  Ada Lovelace  "}, token)
	expectStatus(t, w, http.StatusOK, "update name")
	var user model.User
	decode(t, w, &user)
	if user.Name != "Ada Lovelace" || user.ID != reg.User.ID || user.Email != "profile@example.com" {
		t.Fatalf("unexpected user after rename: %+v", user)
	}
	w = env.request("GET", "/api/v1/auth/me", nil, token)
	decode(t, w, &user)
	if user.Name != "Ada Lovelace" {
		t.Fatalf("name not stored, got %q", user.Name)
	}

	expectStatus(t, env.request("PATCH", "/api/v1/auth/me", map[string]string{"name": strings.Repeat("é", 100)}, token), http.StatusOK, "100 character name")
	expectStatus(t, env.request("PATCH", "/api/v1/auth/me", map[string]string{"name": strings.Repeat("a", 101)}, token), http.StatusBadRequest, "101 character name")
	expectStatus(t, env.request("PATCH", "/api/v1/auth/me", map[string]string{}, token), http.StatusBadRequest, "missing name")
	expectStatus(t, env.request("PATCH", "/api/v1/auth/me", map[string]string{"name": "x"}, ""), http.StatusUnauthorized, "rename without token")

	change := func(current, next string) *httptest.ResponseRecorder {
		return env.request("POST", "/api/v1/auth/password", model.ChangePasswordRequest{CurrentPassword: current, NewPassword: next}, token)
	}
	expectError(t, change("not-my-password", "new-password-1"), http.StatusUnauthorized, "current password is incorrect", "wrong current password")
	expectStatus(t, change("password123", "short"), http.StatusBadRequest, "new password too short")
	expectStatus(t, change("password123", strings.Repeat("p", 73)), http.StatusBadRequest, "new password too long")

	w = change("password123", "new-password-1")
	expectStatus(t, w, http.StatusOK, "change password")
	var status map[string]string
	decode(t, w, &status)
	if status["status"] != "ok" {
		t.Fatalf("expected status ok, got %v", status)
	}
	expectStatus(t, env.request("POST", "/api/v1/auth/login", model.LoginRequest{Email: "profile@example.com", Password: "password123"}, ""),
		http.StatusUnauthorized, "login with old password")
	expectStatus(t, env.request("POST", "/api/v1/auth/login", model.LoginRequest{Email: "profile@example.com", Password: "new-password-1"}, ""),
		http.StatusOK, "login with new password")
}

func TestDeleteAccount(t *testing.T) {
	env := setupTestEnv(t)
	token, user := env.registerUser(t, "doomed@example.com", "password123", "Doomed")
	keeperToken, keeper := env.registerUser(t, "keeper@example.com", "password123", "Keeper")

	// Everything the account owns: an address, a pass, a business with an API
	// key and an OAuth app, and a webhook with a delivery on record.
	addr := env.createAddress(t, token, homeAddress)
	share := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})
	bizID, bizToken := env.createBusiness(t, token, "DoomedCo")
	app := env.createOAuthApp(t, token, bizID, "DoomedCo Checkout")
	w := env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{URL: "https://hooks.example.com/doomed"}, token)
	expectStatus(t, w, http.StatusCreated, "create webhook")
	var wh model.Webhook
	decode(t, w, &wh)
	env.exec(t, `INSERT INTO webhook_deliveries (webhook_id, event, payload, status_code, success) VALUES ($1, 'access', '{}', 200, TRUE)`, wh.ID)
	// A resolution writes an access log and a usage record; billing events
	// reference the user without ON DELETE CASCADE.
	expectStatus(t, env.request("GET", "/api/v1/resolve/"+share.Token, nil, ""), http.StatusOK, "resolve own share")
	env.exec(t, `INSERT INTO billing_events (user_id, stripe_event_id, event_type) VALUES ($1, 'evt_1', 'invoice.paid')`, user.ID)

	// The business also left traces on another user's data, through foreign
	// keys that do not cascade: an access log entry, a label, a delegation
	// and a share created for it by the consent flow.
	keeperAddr := env.createAddress(t, keeperToken, homeAddress)
	keeperShare := env.createShare(t, keeperToken, model.CreateShareRequest{AddressID: keeperAddr.ID, AccessType: model.ShareAccessAuthenticated})
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{
		ShareID: keeperShare.ID, ToBusinessID: bizID, Scope: model.ScopeZone, ScanScope: model.ScopeDelivery,
	}, keeperToken)
	expectStatus(t, w, http.StatusCreated, "keeper delegates to DoomedCo")
	expectStatus(t, env.request("GET", "/api/v1/resolve/"+keeperShare.Token, nil, bizToken), http.StatusOK, "DoomedCo resolves keeper share")
	expectStatus(t, env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareToken: keeperShare.Token}, bizToken), http.StatusCreated, "DoomedCo label")
	code := env.consentCode(t, keeperToken, app.app.ClientID, keeperAddr.ID)
	expectStatus(t, env.exchange(code, app.app.ClientID, app.secret), http.StatusOK, "exchange")
	pendingCode := env.consentCode(t, keeperToken, app.app.ClientID, keeperAddr.ID)

	del := func(password string) *httptest.ResponseRecorder {
		return env.request("DELETE", "/api/v1/auth/me", model.DeleteAccountRequest{Password: password}, token)
	}
	expectError(t, del("wrong-password"), http.StatusUnauthorized, "password is incorrect", "delete with wrong password")
	expectError(t, del(""), http.StatusUnauthorized, "password is incorrect", "delete without password")
	if n := env.queryInt(t, `SELECT COUNT(*) FROM users WHERE id = $1`, user.ID); n != 1 {
		t.Fatal("a refused deletion removed the user")
	}

	w = del("password123")
	expectStatus(t, w, http.StatusNoContent, "delete account")
	if w.Body.Len() != 0 {
		t.Fatalf("204 with a body: %s", w.Body.String())
	}

	for what, n := range map[string]int{
		"users":               env.queryInt(t, `SELECT COUNT(*) FROM users WHERE id = $1`, user.ID),
		"addresses":           env.queryInt(t, `SELECT COUNT(*) FROM addresses WHERE user_id = $1`, user.ID),
		"shares":              env.queryInt(t, `SELECT COUNT(*) FROM shares WHERE user_id = $1`, user.ID),
		"access_logs":         env.queryInt(t, `SELECT COUNT(*) FROM access_logs WHERE share_id = $1`, share.ID),
		"businesses":          env.queryInt(t, `SELECT COUNT(*) FROM businesses WHERE owner_id = $1 OR id = $2`, user.ID, bizID),
		"api_keys":            env.queryInt(t, `SELECT COUNT(*) FROM api_keys WHERE business_id = $1`, bizID),
		"oauth_apps":          env.queryInt(t, `SELECT COUNT(*) FROM oauth_apps WHERE business_id = $1`, bizID),
		"authorization_codes": env.queryInt(t, `SELECT COUNT(*) FROM authorization_codes WHERE business_id = $1 OR user_id = $2`, bizID, user.ID),
		"webhooks":            env.queryInt(t, `SELECT COUNT(*) FROM webhooks WHERE user_id = $1`, user.ID),
		"webhook_deliveries":  env.queryInt(t, `SELECT COUNT(*) FROM webhook_deliveries WHERE webhook_id = $1`, wh.ID),
		"usage_records":       env.queryInt(t, `SELECT COUNT(*) FROM usage_records WHERE user_id = $1`, user.ID),
		"billing_events":      env.queryInt(t, `SELECT COUNT(*) FROM billing_events WHERE user_id = $1`, user.ID),
		"email_codes":         env.queryInt(t, `SELECT COUNT(*) FROM email_codes WHERE user_id = $1`, user.ID),
		"delegations":         env.queryInt(t, `SELECT COUNT(*) FROM delegations WHERE to_business_id = $1 OR from_business_id = $1`, bizID),
		"labels":              env.queryInt(t, `SELECT COUNT(*) FROM labels WHERE business_id = $1`, bizID),
		"business refs":       env.queryInt(t, `SELECT (SELECT COUNT(*) FROM access_logs WHERE business_id = $1) + (SELECT COUNT(*) FROM shares WHERE delegated_to_business_id = $1)`, bizID),
	} {
		if n != 0 {
			t.Errorf("%s: %d rows left after account deletion", what, n)
		}
	}

	// The old token is dead everywhere, and the credentials no longer log in.
	if w = env.request("GET", "/api/v1/auth/me", nil, token); w.Code == http.StatusOK {
		t.Fatalf("old token still reads the account: %s", w.Body.String())
	}
	expectStatus(t, env.request("GET", "/api/v1/addresses", nil, token), http.StatusUnauthorized, "old token on the vault")
	expectStatus(t, env.request("POST", "/api/v1/auth/login", model.LoginRequest{Email: "doomed@example.com", Password: "password123"}, ""),
		http.StatusUnauthorized, "login after deletion")
	if w = env.exchange(pendingCode, app.app.ClientID, app.secret); w.Code == http.StatusOK {
		t.Fatal("a deleted business exchanged an authorization code")
	}

	// The other user keeps their data, including the audit trail of what the
	// deleted business did.
	if n := env.queryInt(t, `SELECT COUNT(*) FROM users WHERE id = $1`, keeper.ID); n != 1 {
		t.Fatal("deleting one account removed another")
	}
	if n := env.queryInt(t, `SELECT COUNT(*) FROM shares WHERE user_id = $1`, keeper.ID); n != 2 {
		t.Fatalf("keeper should still have 2 shares, has %d", n)
	}
	logs := env.accessLogs(t, keeperToken, keeperShare.ID)
	if len(logs) != 1 || logs[0].BusinessName != "DoomedCo" || logs[0].BusinessID != "" {
		t.Fatalf("keeper's audit trail should keep the entry with the business name only, got %+v", logs)
	}
	// The email address is free again.
	expectStatus(t, env.request("POST", "/api/v1/auth/register", model.RegisterRequest{Email: "doomed@example.com", Password: "password123"}, ""),
		http.StatusCreated, "register again")
}

func TestOAuthAppListAndRevoke(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "apps@example.com", "password123", "Apps")
	otherToken, _ := env.registerUser(t, "apps-other@example.com", "password123", "Other")
	bizID, _ := env.createBusiness(t, token, "ShopMart")
	otherBizID, _ := env.createBusiness(t, otherToken, "Elsewhere")
	addr := env.createAddress(t, token, homeAddress)

	expectEmptyList(t, env.request("GET", "/api/v1/businesses/"+bizID+"/oauth-apps", nil, token), "no apps yet")

	first := env.createOAuthApp(t, token, bizID, "Checkout")
	time.Sleep(5 * time.Millisecond)
	second := env.createOAuthApp(t, token, bizID, "Mobile")
	env.createOAuthApp(t, otherToken, otherBizID, "Not Mine")

	w := env.request("GET", "/api/v1/businesses/"+bizID+"/oauth-apps", nil, token)
	expectStatus(t, w, http.StatusOK, "list apps")
	var apps []model.OAuthApp
	decode(t, w, &apps)
	if len(apps) != 2 || apps[0].ID != second.app.ID || apps[1].ID != first.app.ID {
		t.Fatalf("expected [Mobile, Checkout] newest first, got %+v", apps)
	}
	if !apps[0].Active || apps[1].ClientID != first.app.ClientID || apps[1].BusinessID != bizID || len(apps[1].RedirectURIs) != 1 {
		t.Fatalf("unexpected app fields: %+v", apps)
	}
	if body := w.Body.String(); strings.Contains(body, "secret") || strings.Contains(body, first.secret) || strings.Contains(body, second.secret) {
		t.Fatalf("app list exposes a secret: %s", body)
	}

	// Ownership: another user's business and apps look like they do not exist.
	expectError(t, env.request("GET", "/api/v1/businesses/"+bizID+"/oauth-apps", nil, otherToken), http.StatusNotFound, "business not found", "list apps of someone else's business")
	expectError(t, env.request("GET", "/api/v1/businesses/not-a-uuid/oauth-apps", nil, token), http.StatusNotFound, "business not found", "list apps of a malformed business id")
	expectStatus(t, env.request("PATCH", "/api/v1/oauth-apps/"+first.app.ID+"/revoke", nil, otherToken), http.StatusNotFound, "revoke someone else's app")
	expectStatus(t, env.request("PATCH", "/api/v1/oauth-apps/not-a-uuid/revoke", nil, token), http.StatusNotFound, "revoke a malformed id")

	authorize := func(clientID string) *httptest.ResponseRecorder {
		return env.request("GET", "/api/v1/oauth/authorize?client_id="+clientID+"&redirect_uri="+url.QueryEscape(oauthCallback), nil, token)
	}
	expectStatus(t, authorize(first.app.ClientID), http.StatusOK, "authorize while active")
	pending := env.consentCode(t, token, first.app.ClientID, addr.ID)

	// A code belongs to the app that asked for it: a sibling app of the same
	// business cannot redeem it.
	expectStatus(t, env.exchange(pending, second.app.ClientID, second.secret), http.StatusBadRequest, "exchange by a different app")

	w = env.request("PATCH", "/api/v1/oauth-apps/"+first.app.ID+"/revoke", nil, token)
	expectStatus(t, w, http.StatusOK, "revoke app")
	var status map[string]string
	decode(t, w, &status)
	if status["status"] != "revoked" {
		t.Fatalf("expected status revoked, got %v", status)
	}

	// A revoked app is refused on every path of the consent flow.
	expectStatus(t, authorize(first.app.ClientID), http.StatusNotFound, "authorize after revoke")
	expectStatus(t, env.consent(token, first.app.ClientID, addr.ID), http.StatusNotFound, "consent after revoke")
	expectStatus(t, env.exchange(pending, first.app.ClientID, first.secret), http.StatusUnauthorized, "exchange after revoke")
	if n := env.queryInt(t, `SELECT COUNT(*) FROM shares WHERE delegated_to_business_id = $1`, bizID); n != 0 {
		t.Fatalf("a revoked app obtained a share")
	}

	// The sibling app is unaffected.
	code := env.consentCode(t, token, second.app.ClientID, addr.ID)
	expectStatus(t, env.exchange(code, second.app.ClientID, second.secret), http.StatusOK, "exchange by the active app")

	w = env.request("GET", "/api/v1/businesses/"+bizID+"/oauth-apps", nil, token)
	decode(t, w, &apps)
	if len(apps) != 2 || !apps[0].Active || apps[1].Active {
		t.Fatalf("expected Mobile active and Checkout revoked, got %+v", apps)
	}
}

func TestWebhookDeliveriesAndSecret(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "deliveries@example.com", "password123", "Deliveries")
	otherToken, _ := env.registerUser(t, "deliveries-other@example.com", "password123", "Other")

	w := env.request("POST", "/api/v1/webhooks", model.CreateWebhookRequest{URL: "https://hooks.example.com/a"}, token)
	expectStatus(t, w, http.StatusCreated, "create webhook")
	var wh model.Webhook
	decode(t, w, &wh)
	if wh.Secret == "" {
		t.Fatal("create must return the signing secret")
	}

	// The secret is shown once: the list never carries it.
	w = env.request("GET", "/api/v1/webhooks", nil, token)
	expectStatus(t, w, http.StatusOK, "list webhooks")
	if body := w.Body.String(); strings.Contains(body, wh.Secret) || strings.Contains(body, `"secret"`) {
		t.Fatalf("webhook list exposes the signing secret: %s", body)
	}
	var listed []model.Webhook
	decode(t, w, &listed)
	if len(listed) != 1 || listed[0].ID != wh.ID || listed[0].URL != wh.URL {
		t.Fatalf("unexpected webhook list: %+v", listed)
	}

	path := "/api/v1/webhooks/" + wh.ID + "/deliveries"
	expectEmptyList(t, env.request("GET", path, nil, token), "no deliveries yet")

	base := time.Now().Add(-time.Hour)
	insert := func(event string, status interface{}, success bool, at time.Time) {
		env.exec(t,
			`INSERT INTO webhook_deliveries (webhook_id, event, payload, status_code, response_body, success, attempted_at)
			 VALUES ($1, $2, '{"data":{"token":"payload-marker"}}', $3, 'response-marker', $4, $5)`,
			wh.ID, event, status, success, at)
	}
	insert("access", 200, true, base)
	insert("scan", 500, false, base.Add(time.Minute))
	insert("delivered", 0, false, base.Add(2*time.Minute)) // no HTTP response
	insert("access", nil, false, base.Add(3*time.Minute))

	w = env.request("GET", path, nil, token)
	expectStatus(t, w, http.StatusOK, "list deliveries")
	if body := w.Body.String(); strings.Contains(body, "payload") || strings.Contains(body, "response") {
		t.Fatalf("deliveries expose the payload or the response body: %s", body)
	}
	var raw []map[string]interface{}
	decode(t, w, &raw)
	if len(raw) != 4 {
		t.Fatalf("expected 4 deliveries, got %d", len(raw))
	}
	for _, d := range raw {
		if len(d) != 5 {
			t.Fatalf("a delivery must have exactly id, event, status_code, success, attempted_at: %v", d)
		}
		for _, k := range []string{"id", "event", "status_code", "success", "attempted_at"} {
			if _, ok := d[k]; !ok {
				t.Fatalf("delivery misses %q: %v", k, d)
			}
		}
	}
	// Newest first; an attempt without an HTTP response has a null status code.
	if raw[0]["event"] != "access" || raw[0]["status_code"] != nil || raw[0]["success"] != false {
		t.Fatalf("unexpected newest delivery: %v", raw[0])
	}
	if raw[1]["event"] != "delivered" || raw[1]["status_code"] != nil {
		t.Fatalf("a stored status of 0 should read as null: %v", raw[1])
	}
	if raw[2]["status_code"] != float64(500) || raw[2]["success"] != false {
		t.Fatalf("unexpected failed delivery: %v", raw[2])
	}
	if raw[3]["status_code"] != float64(200) || raw[3]["success"] != true || raw[3]["event"] != "access" {
		t.Fatalf("unexpected oldest delivery: %v", raw[3])
	}

	w = env.request("GET", path+"?limit=1", nil, token)
	decode(t, w, &raw)
	if len(raw) != 1 {
		t.Fatalf("limit=1: got %d deliveries", len(raw))
	}

	expectError(t, env.request("GET", path, nil, otherToken), http.StatusNotFound, "webhook not found", "someone else's webhook")
	expectStatus(t, env.request("GET", "/api/v1/webhooks/00000000-0000-0000-0000-000000000000/deliveries", nil, token), http.StatusNotFound, "unknown webhook")
	expectStatus(t, env.request("GET", "/api/v1/webhooks/not-a-uuid/deliveries", nil, token), http.StatusNotFound, "malformed webhook id")
}

func TestBusinessLabelsAndGrants(t *testing.T) {
	env := setupTestEnv(t)
	f := setupDelivery(t, env)
	// setupDelivery does not keep the admins' user tokens.
	login := func(email string) string {
		w := env.request("POST", "/api/v1/auth/login", model.LoginRequest{Email: email, Password: "password123"}, "")
		expectStatus(t, w, http.StatusOK, "login "+email)
		var resp model.AuthResponse
		decode(t, w, &resp)
		return resp.Token
	}
	carrierAdmin, retailerAdmin, otherAdmin := login("carrier@example.com"), login("retailer@example.com"), login("other@example.com")

	labelsPath := "/api/v1/businesses/" + f.carrierID + "/labels"
	expectEmptyList(t, env.request("GET", labelsPath, nil, carrierAdmin), "no labels yet")

	first := f.createLabel(t, time.Hour)
	time.Sleep(5 * time.Millisecond)
	second := f.createLabel(t, 2*time.Hour)
	// A label the owner prints for themselves belongs to no business.
	expectStatus(t, env.request("POST", "/api/v1/labels", model.CreateLabelRequest{ShareID: f.share.ID}, f.ownerToken), http.StatusCreated, "owner label")

	w := env.request("GET", labelsPath, nil, carrierAdmin)
	expectStatus(t, w, http.StatusOK, "list labels")
	var labels []model.Label
	decode(t, w, &labels)
	if len(labels) != 2 || labels[0].ID != second.ID || labels[1].ID != first.ID {
		t.Fatalf("expected the carrier's two labels newest first, got %+v", labels)
	}
	if labels[1].ReferenceCode != first.ReferenceCode || labels[1].BusinessID != f.carrierID || labels[1].ShareID != f.share.ID || labels[1].WindowStart == nil {
		t.Fatalf("unexpected label: %+v", labels[1])
	}
	if body := w.Body.String(); strings.Contains(body, f.share.Token) || strings.Contains(body, "Vault Street") {
		t.Fatalf("label list exposes the token or the address: %s", body)
	}
	w = env.request("GET", labelsPath+"?limit=1", nil, carrierAdmin)
	decode(t, w, &labels)
	if len(labels) != 1 || labels[0].ID != second.ID {
		t.Fatalf("limit=1: got %+v", labels)
	}
	expectEmptyList(t, env.request("GET", "/api/v1/businesses/"+f.retailerID+"/labels", nil, retailerAdmin), "retailer created no labels")
	expectError(t, env.request("GET", labelsPath, nil, otherAdmin), http.StatusNotFound, "business not found", "labels of someone else's business")
	expectError(t, env.request("GET", labelsPath, nil, f.ownerToken), http.StatusNotFound, "business not found", "labels seen by the share owner")
	expectStatus(t, env.request("GET", labelsPath, nil, f.carrierToken), http.StatusUnauthorized, "labels with a business token")

	// Grants: what each business has been given.
	grantsPath := "/api/v1/businesses/" + f.carrierID + "/grants"
	w = env.request("GET", grantsPath, nil, carrierAdmin)
	expectStatus(t, w, http.StatusOK, "carrier grants")
	var grants []model.Delegation
	decode(t, w, &grants)
	if len(grants) != 1 {
		t.Fatalf("expected one grant for the carrier, got %+v", grants)
	}
	g := grants[0]
	if g.ShareID != f.share.ID || g.ToBusinessID != f.carrierID || g.FromBusinessID != f.retailerID ||
		g.ToBusinessName != "SwiftParcel" || g.FromBusinessName != "ShopMart" ||
		g.Scope != model.ScopeZone || g.ScanScope != model.ScopeDelivery || !g.Active || g.Note != "order #1001" {
		t.Fatalf("unexpected carrier grant: %+v", g)
	}
	if body := w.Body.String(); strings.Contains(body, f.share.Token) || strings.Contains(body, "Vault Street") || strings.Contains(body, "Berlin") {
		t.Fatalf("grants expose the share token or address data: %s", body)
	}

	// A second, newer grant comes first; one made by the owner has no sender.
	time.Sleep(5 * time.Millisecond)
	w = env.request("POST", "/api/v1/delegations", model.CreateDelegationRequest{ShareID: f.share.ID, ToBusinessID: f.carrierID, Scope: model.ScopeVerify}, f.ownerToken)
	expectStatus(t, w, http.StatusCreated, "owner delegates to carrier")
	w = env.request("GET", grantsPath, nil, carrierAdmin)
	grants = nil // decoding into a used slice would keep omitted fields
	decode(t, w, &grants)
	if len(grants) != 2 || grants[0].Scope != model.ScopeVerify || grants[0].FromBusinessID != "" || grants[0].FromBusinessName != "" || grants[1].ID != g.ID {
		t.Fatalf("expected the owner's grant first, got %+v", grants)
	}
	var raw []map[string]interface{}
	decode(t, w, &raw)
	if _, ok := raw[0]["from_business_name"]; ok {
		t.Fatalf("from_business_name should be omitted for an owner grant: %v", raw[0])
	}

	expectEmptyList(t, env.request("GET", "/api/v1/businesses/"+f.otherID+"/grants", nil, otherAdmin), "a business without grants")
	expectError(t, env.request("GET", grantsPath, nil, otherAdmin), http.StatusNotFound, "business not found", "grants of someone else's business")
	expectError(t, env.request("GET", grantsPath, nil, f.ownerToken), http.StatusNotFound, "business not found", "grants seen by the share owner")
	expectStatus(t, env.request("GET", "/api/v1/businesses/not-a-uuid/grants", nil, carrierAdmin), http.StatusNotFound, "malformed business id")

	// The owner's view of the share's delegations carries the same names.
	w = env.request("GET", "/api/v1/shares/"+f.share.ID+"/delegations", nil, f.ownerToken)
	expectStatus(t, w, http.StatusOK, "delegations of the share")
	var delegations []model.Delegation
	decode(t, w, &delegations)
	if len(delegations) != 3 {
		t.Fatalf("expected 3 delegations, got %d", len(delegations))
	}
	byTo := map[string]model.Delegation{}
	for _, d := range delegations {
		byTo[d.ToBusinessID+"/"+d.FromBusinessID] = d
	}
	if d := byTo[f.retailerID+"/"]; d.ToBusinessName != "ShopMart" || d.FromBusinessName != "" {
		t.Fatalf("owner -> retailer delegation names: %+v", d)
	}
	if d := byTo[f.carrierID+"/"+f.retailerID]; d.ToBusinessName != "SwiftParcel" || d.FromBusinessName != "ShopMart" {
		t.Fatalf("retailer -> carrier delegation names: %+v", d)
	}
}

func TestBillingUsageReportsAllowance(t *testing.T) {
	env := setupTestEnv(t)
	token, user := env.registerUser(t, "usage@example.com", "password123", "Usage")

	usage := func() map[string]interface{} {
		t.Helper()
		w := env.request("GET", "/api/v1/billing/usage", nil, token)
		expectStatus(t, w, http.StatusOK, "usage")
		var m map[string]interface{}
		decode(t, w, &m)
		return m
	}
	expect := func(m map[string]interface{}, want map[string]float64) {
		t.Helper()
		for k, v := range want {
			if m[k] != v {
				t.Fatalf("%s: expected %v, got %v (%v)", k, v, m[k], m)
			}
		}
	}

	expect(usage(), map[string]float64{"addresses_used": 0, "addresses_limit": 3, "shares_used": 0, "shares_limit": 10, "resolutions_limit": 250, "requests_limit": 3, "request_answers_limit": 100})

	addr := env.createAddress(t, token, homeAddress)
	env.createAddress(t, token, homeAddress)
	keep := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})
	revoked := env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})
	expectStatus(t, env.request("PATCH", "/api/v1/shares/"+revoked.ID+"/revoke", nil, token), http.StatusOK, "revoke")
	_ = keep

	// Revoked passes do not count, exactly as in the limit check.
	m := usage()
	expect(m, map[string]float64{"addresses_used": 2, "addresses_limit": 3, "shares_used": 1, "shares_limit": 10})
	if m["plan"] != "free" || m["hard_limit"] != true {
		t.Fatalf("existing usage fields changed: %v", m)
	}

	env.setPlan(t, user.ID, "pro")
	expect(usage(), map[string]float64{"addresses_used": 2, "addresses_limit": -1, "shares_used": 1, "shares_limit": -1})
}

func TestPlanLimitsAreEnforced(t *testing.T) {
	env := setupTestEnv(t)
	token, user := env.registerUser(t, "limits@example.com", "password123", "Limits")
	otherToken, _ := env.registerUser(t, "limits-shop@example.com", "password123", "Shop")
	bizID, _ := env.createBusiness(t, otherToken, "ShopMart")
	app := env.createOAuthApp(t, otherToken, bizID, "Checkout")

	newAddress := func() *httptest.ResponseRecorder {
		return env.request("POST", "/api/v1/addresses", homeAddress, token)
	}
	var addr model.Address
	for i := 0; i < 3; i++ {
		w := newAddress()
		expectStatus(t, w, http.StatusCreated, fmt.Sprintf("address %d", i+1))
		decode(t, w, &addr)
	}
	expectError(t, newAddress(), http.StatusPaymentRequired, "address limit reached for your plan", "4th address on the free plan")
	if n := env.queryInt(t, `SELECT COUNT(*) FROM addresses WHERE user_id = $1`, user.ID); n != 3 {
		t.Fatalf("expected 3 addresses, got %d", n)
	}

	newShare := func() *httptest.ResponseRecorder {
		return env.request("POST", "/api/v1/shares", model.CreateShareRequest{AddressID: addr.ID}, token)
	}
	var last model.Share
	for i := 0; i < 9; i++ {
		last = env.createShare(t, token, model.CreateShareRequest{AddressID: addr.ID})
	}

	// The consent flow creates a pass too. With one left the user can consent
	// twice, but only the first code turns into a share.
	codeA := env.consentCode(t, token, app.app.ClientID, addr.ID)
	codeB := env.consentCode(t, token, app.app.ClientID, addr.ID)
	expectStatus(t, env.exchange(codeA, app.app.ClientID, app.secret), http.StatusOK, "exchange for the 10th pass")
	expectError(t, env.exchange(codeB, app.app.ClientID, app.secret), http.StatusPaymentRequired, "pass limit reached for your plan", "exchange past the limit")

	expectError(t, newShare(), http.StatusPaymentRequired, "pass limit reached for your plan", "11th pass on the free plan")
	expectError(t, env.consent(token, app.app.ClientID, addr.ID), http.StatusPaymentRequired, "pass limit reached for your plan", "consent at the limit")
	if n := env.queryInt(t, `SELECT COUNT(*) FROM shares WHERE user_id = $1`, user.ID); n != 10 {
		t.Fatalf("expected 10 shares, got %d", n)
	}

	// Revoking a pass frees a slot; the refused exchange did not burn its code.
	expectStatus(t, env.request("PATCH", "/api/v1/shares/"+last.ID+"/revoke", nil, token), http.StatusOK, "revoke")
	expectStatus(t, env.exchange(codeB, app.app.ClientID, app.secret), http.StatusOK, "exchange after a slot was freed")
	expectStatus(t, newShare(), http.StatusPaymentRequired, "full again")

	// Deleting an address frees an address slot.
	spare := env.queryInt(t, `SELECT COUNT(*) FROM addresses WHERE user_id = $1 AND id <> $2`, user.ID, addr.ID)
	if spare != 2 {
		t.Fatalf("expected 2 spare addresses, got %d", spare)
	}
	env.exec(t, `DELETE FROM addresses WHERE id = (SELECT id FROM addresses WHERE user_id = $1 AND id <> $2 LIMIT 1)`, user.ID, addr.ID)
	expectStatus(t, newAddress(), http.StatusCreated, "address after one was deleted")
	expectStatus(t, newAddress(), http.StatusPaymentRequired, "address limit again")

	// A paid plan has no cap on either.
	env.setPlan(t, user.ID, "pro")
	expectStatus(t, newAddress(), http.StatusCreated, "4th address on pro")
	expectStatus(t, newShare(), http.StatusCreated, "11th pass on pro")
	expectStatus(t, env.consent(token, app.app.ClientID, addr.ID), http.StatusOK, "consent on pro")
}

func TestPlanLimitHoldsUnderConcurrency(t *testing.T) {
	env := setupTestEnv(t)
	token, user := env.registerUser(t, "race@example.com", "password123", "Race")

	var wg sync.WaitGroup
	codes := make([]int, 8)
	for i := range codes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i] = env.request("POST", "/api/v1/addresses", homeAddress, token).Code
		}(i)
	}
	wg.Wait()

	created := 0
	for _, c := range codes {
		switch c {
		case http.StatusCreated:
			created++
		case http.StatusPaymentRequired:
		default:
			t.Fatalf("unexpected status %d", c)
		}
	}
	if n := env.queryInt(t, `SELECT COUNT(*) FROM addresses WHERE user_id = $1`, user.ID); created != 3 || n != 3 {
		t.Fatalf("expected exactly 3 addresses, got %d created and %d stored", created, n)
	}
}

// ─── Address requests ───────────────────────────────────────

type requestFixture struct {
	Request model.AddressRequest `json:"request"`
	URL     string               `json:"url"`
}

func (e *testEnv) createRequest(t *testing.T, token string, req model.CreateAddressRequestRequest) requestFixture {
	t.Helper()
	w := e.request("POST", "/api/v1/requests", req, token)
	expectStatus(t, w, http.StatusCreated, "create request")
	var f requestFixture
	decode(t, w, &f)
	return f
}

func (e *testEnv) answer(linkToken, addressID, userToken string) *httptest.ResponseRecorder {
	return e.request("POST", "/api/v1/request-links/"+linkToken+"/answer", model.AnswerRequestRequest{AddressID: addressID}, userToken)
}

func (e *testEnv) requestDetail(t *testing.T, token, requestID string) model.AddressRequestDetail {
	t.Helper()
	w := e.request("GET", "/api/v1/requests/"+requestID, nil, token)
	expectStatus(t, w, http.StatusOK, "request detail")
	var d model.AddressRequestDetail
	decode(t, w, &d)
	return d
}

func (e *testEnv) usage(t *testing.T, token string) map[string]interface{} {
	t.Helper()
	w := e.request("GET", "/api/v1/billing/usage", nil, token)
	expectStatus(t, w, http.StatusOK, "usage")
	var m map[string]interface{}
	decode(t, w, &m)
	return m
}

func TestAddressRequestFlow(t *testing.T) {
	env := setupTestEnv(t)
	collector, _ := env.registerUser(t, "mara@example.com", "password123", "Mara")
	guest, _ := env.registerUser(t, "ada@example.com", "password123", "Ada")
	stranger, _ := env.registerUser(t, "eve@example.com", "password123", "Eve")
	home := env.createAddress(t, guest, homeAddress)

	expectError(t, env.request("POST", "/api/v1/requests", model.CreateAddressRequestRequest{Title: "  "}, collector),
		http.StatusBadRequest, "a title of at most 120 characters, a valid scope and a closing date in the future are required", "request without a title")

	made := env.createRequest(t, collector, model.CreateAddressRequestRequest{Title: "Wedding invitations", Note: "For the invitation."})
	req := made.Request
	if req.Scope != model.ScopeDelivery || !req.Open || !strings.HasSuffix(made.URL, "/request?t="+req.Token) {
		t.Fatalf("unexpected request: %+v url %s", req, made.URL)
	}

	// Anyone holding the link sees who asks and for what, and nothing more.
	w := env.request("GET", "/api/v1/request-links/"+req.Token, nil, "")
	expectStatus(t, w, http.StatusOK, "request link")
	var link model.RequestLink
	decode(t, w, &link)
	if link.Title != "Wedding invitations" || link.RequesterName != "Mara" || link.RequesterEmail != "m•••@example.com" || !link.Open || link.Scope != model.ScopeDelivery {
		t.Fatalf("unexpected link: %+v", link)
	}
	if strings.Contains(w.Body.String(), "mara@example.com") {
		t.Fatalf("the link shows the collector's full email: %s", w.Body.String())
	}
	expectStatus(t, env.request("GET", "/api/v1/request-links/nope", nil, ""), http.StatusNotFound, "unknown link")

	// Answering needs an account, and the address must be the caller's own.
	expectStatus(t, env.answer(req.Token, home.ID, ""), http.StatusUnauthorized, "answer signed out")
	expectError(t, env.answer(req.Token, home.ID, collector), http.StatusConflict, "this is your own request", "answer own request")
	expectError(t, env.answer(req.Token, home.ID, stranger), http.StatusNotFound, "address not found", "answer with someone else's address")

	w = env.answer(req.Token, home.ID, guest)
	expectStatus(t, w, http.StatusOK, "answer")
	var pass model.Share
	decode(t, w, &pass)
	if pass.AccessType != model.ShareAccessAuthenticated || pass.Scope != model.ScopeDelivery || !pass.Active || pass.RequestID != req.ID {
		t.Fatalf("unexpected pass: %+v", pass)
	}

	// The pass is not a link: its token resolves for nobody.
	expectStatus(t, env.request("GET", "/api/v1/resolve/"+pass.Token, nil, ""), http.StatusUnauthorized, "resolve by token")

	// It does not use up the answerer's own allowance.
	if got := env.usage(t, guest)["shares_used"]; got != float64(0) {
		t.Fatalf("answering used the answerer's pass allowance: %v", got)
	}

	// The answerer sees who holds it.
	w = env.request("GET", "/api/v1/shares", nil, guest)
	var passes []model.Share
	decode(t, w, &passes)
	if len(passes) != 1 || passes[0].HeldBy != "Mara" || passes[0].RequestTitle != "Wedding invitations" || passes[0].RequestID != req.ID {
		t.Fatalf("unexpected pass list: %+v", passes)
	}

	// Only the collector reaches the answers.
	answerPath := "/api/v1/requests/" + req.ID + "/answers/" + pass.ID
	expectStatus(t, env.request("GET", "/api/v1/requests/"+req.ID, nil, stranger), http.StatusNotFound, "detail as a stranger")
	expectStatus(t, env.request("GET", answerPath, nil, stranger), http.StatusNotFound, "read as a stranger")
	expectStatus(t, env.request("GET", answerPath, nil, guest), http.StatusNotFound, "read as the answerer")
	expectStatus(t, env.request("GET", "/api/v1/requests/"+req.ID+"/export", nil, stranger), http.StatusNotFound, "export as a stranger")

	state := func(want string) model.AddressRequestDetail {
		t.Helper()
		d := env.requestDetail(t, collector, req.ID)
		if len(d.Answers) != 1 || d.Answers[0].State != want || d.Answers[0].Name != "Ada" || d.Answers[0].ShareID != pass.ID {
			t.Fatalf("expected one %q answer by Ada, got %+v", want, d.Answers)
		}
		return d
	}
	if d := state(model.AnswerNew); d.Request.Answers != 1 || d.Request.Unread != 1 {
		t.Fatalf("unexpected counts: %+v", d.Request)
	}
	if strings.Contains(env.request("GET", "/api/v1/requests/"+req.ID, nil, collector).Body.String(), "Vault Street") {
		t.Fatal("the answer list carries an address")
	}

	// Reading is scoped, logged for the answerer and counted for the collector.
	w = env.request("GET", answerPath, nil, collector)
	expectStatus(t, w, http.StatusOK, "read answer")
	var read model.AnswerAddress
	decode(t, w, &read)
	if read.Address.Line1 != "12 Vault Street" || read.Address.Phone != "" || read.Scope != "delivery" || read.Name != "Ada" {
		t.Fatalf("unexpected read: %+v", read)
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("an address was served cacheable")
	}
	state(model.AnswerRead)
	logs := env.accessLogs(t, guest, pass.ID)
	if len(logs) != 1 || logs[0].ReaderName != "Mara" || logs[0].Event != model.AccessEventResolve || logs[0].Outcome != model.OutcomeAllowed {
		t.Fatalf("unexpected access log: %+v", logs)
	}
	if c, g := env.usage(t, collector)["resolutions_used"], env.usage(t, guest)["resolutions_used"]; c != float64(1) || g != float64(0) {
		t.Fatalf("expected the read to count for the collector only, got collector %v, answerer %v", c, g)
	}

	// The answerer moves: the collector is told, and reads the new address.
	street := "7 New Lane"
	expectStatus(t, env.request("PUT", "/api/v1/addresses/"+home.ID, model.UpdateAddressRequest{Line1: &street}, guest), http.StatusOK, "update address")
	if d := state(model.AnswerChanged); d.Request.Changed != 1 {
		t.Fatalf("unexpected counts: %+v", d.Request)
	}

	w = env.request("GET", "/api/v1/requests/"+req.ID+"/export", nil, collector)
	expectStatus(t, w, http.StatusOK, "export")
	if ct := w.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/csv") {
		t.Fatalf("export content type %q", ct)
	}
	csv := w.Body.String()
	if !strings.HasPrefix(csv, "Name,Recipient,Address line 1,") || !strings.Contains(csv, "Ada,Ada Lovelace,7 New Lane,Flat 3,10115,Berlin,BE,DE,,") {
		t.Fatalf("unexpected export:\n%s", csv)
	}
	state(model.AnswerRead)
	logs = env.accessLogs(t, guest, pass.ID)
	if len(logs) != 2 || logs[0].Event != model.AccessEventExport || logs[0].ReaderName != "Mara" {
		t.Fatalf("the export was not logged: %+v", logs)
	}

	// Withdrawing ends access at once.
	expectStatus(t, env.request("PATCH", "/api/v1/shares/"+pass.ID+"/revoke", nil, guest), http.StatusOK, "withdraw")
	expectError(t, env.request("GET", answerPath, nil, collector), http.StatusGone, "this answer was withdrawn", "read after withdrawal")
	if d := state(model.AnswerWithdrawn); d.Request.Answers != 0 || d.Request.Withdrawn != 1 {
		t.Fatalf("unexpected counts: %+v", d.Request)
	}
	w = env.request("GET", "/api/v1/requests/"+req.ID+"/export", nil, collector)
	expectStatus(t, w, http.StatusOK, "export after withdrawal")
	if strings.Contains(w.Body.String(), "New Lane") {
		t.Fatalf("a withdrawn answer was exported:\n%s", w.Body.String())
	}
	if n := len(env.accessLogs(t, guest, pass.ID)); n != 2 {
		t.Fatalf("refused reads changed the log: %d entries", n)
	}

	// Answering again gives access again, on the same pass.
	w = env.answer(req.Token, home.ID, guest)
	expectStatus(t, w, http.StatusOK, "answer again")
	var again model.Share
	decode(t, w, &again)
	if again.ID != pass.ID || !again.Active {
		t.Fatalf("expected the same pass, active: %+v", again)
	}
	state(model.AnswerChanged)

	// A closed request takes no new answers and keeps the ones it has.
	theirs := env.createAddress(t, stranger, homeAddress)
	expectStatus(t, env.request("PATCH", "/api/v1/requests/"+req.ID+"/close", nil, stranger), http.StatusNotFound, "close as a stranger")
	expectStatus(t, env.request("PATCH", "/api/v1/requests/"+req.ID+"/close", nil, collector), http.StatusOK, "close")
	expectError(t, env.answer(req.Token, theirs.ID, stranger), http.StatusGone, "this request is closed", "answer a closed request")
	expectStatus(t, env.request("GET", answerPath, nil, collector), http.StatusOK, "read after closing")
	link = model.RequestLink{}
	decode(t, env.request("GET", "/api/v1/request-links/"+req.Token, nil, ""), &link)
	if link.Open {
		t.Fatal("a closed request shows as open")
	}

	// Deleting the request revokes its passes; the answerer keeps pass and log.
	expectStatus(t, env.request("DELETE", "/api/v1/requests/"+req.ID, nil, stranger), http.StatusNotFound, "delete as a stranger")
	expectStatus(t, env.request("DELETE", "/api/v1/requests/"+req.ID, nil, collector), http.StatusNoContent, "delete")
	expectStatus(t, env.request("GET", "/api/v1/request-links/"+req.Token, nil, ""), http.StatusNotFound, "link after delete")
	var after []model.Share // a fresh slice: decoding into a used one keeps fields the response omits
	decode(t, env.request("GET", "/api/v1/shares", nil, guest), &after)
	if len(after) != 1 || after[0].Active || after[0].HeldBy != "Mara" || after[0].RequestID != "" {
		t.Fatalf("unexpected pass after the request was deleted: %+v", after)
	}
	if n := len(env.accessLogs(t, guest, pass.ID)); n != 3 {
		t.Fatalf("expected the log to survive with 3 entries, got %d", n)
	}
}

func TestAddressRequestLimits(t *testing.T) {
	env := setupTestEnv(t)
	collector, collectorUser := env.registerUser(t, "host@example.com", "password123", "Host")

	free := service.PlanLimits["free"]
	t.Cleanup(func() { service.PlanLimits["free"] = free })
	// Small numbers, so the test reaches each limit quickly. The real ones are
	// in TestBillingUsageReportsAllowance.
	capped := free
	capped.OpenRequests, capped.RequestAnswers, capped.ResolutionsPerMonth = 1, 2, 50
	service.PlanLimits["free"] = capped

	// With one open request allowed, closing it makes room for the next.
	first := env.createRequest(t, collector, model.CreateAddressRequestRequest{Title: "First"}).Request
	second := func() *httptest.ResponseRecorder {
		return env.request("POST", "/api/v1/requests", model.CreateAddressRequestRequest{Title: "Second"}, collector)
	}
	expectError(t, second(), http.StatusPaymentRequired, "open request limit reached for your plan", "second open request")
	if u := env.usage(t, collector); u["requests_open"] != float64(1) || u["requests_limit"] != float64(1) || u["request_answers_limit"] != float64(2) {
		t.Fatalf("unexpected usage: %v", u)
	}
	expectStatus(t, env.request("PATCH", "/api/v1/requests/"+first.ID+"/close", nil, collector), http.StatusOK, "close")
	expectStatus(t, second(), http.StatusCreated, "request after closing the first")
	expectStatus(t, second(), http.StatusPaymentRequired, "full again")

	var list []model.AddressRequest
	decode(t, env.request("GET", "/api/v1/requests", nil, collector), &list)
	if len(list) != 2 || list[0].Title != "Second" || !list[0].Open || list[1].Open {
		t.Fatalf("unexpected list: %+v", list)
	}
	open := list[0]

	// An answerer already at their own pass limit can still answer.
	type person struct {
		token string
		addr  model.Address
		pass  model.Share
	}
	people := make([]person, 3)
	for i := range people {
		people[i].token, _ = env.registerUser(t, fmt.Sprintf("guest%d@example.com", i), "password123", fmt.Sprintf("Guest %d", i))
		people[i].addr = env.createAddress(t, people[i].token, homeAddress)
	}
	for i := 0; i < 10; i++ {
		env.createShare(t, people[0].token, model.CreateShareRequest{AddressID: people[0].addr.ID})
	}
	expectStatus(t, env.request("POST", "/api/v1/shares", model.CreateShareRequest{AddressID: people[0].addr.ID}, people[0].token), http.StatusPaymentRequired, "11th pass")
	for i := 0; i < 2; i++ {
		w := env.answer(open.Token, people[i].addr.ID, people[i].token)
		expectStatus(t, w, http.StatusOK, fmt.Sprintf("answer %d", i))
		decode(t, w, &people[i].pass)
	}

	// The request holds as many answers as the collector's plan allows.
	expectError(t, env.answer(open.Token, people[2].addr.ID, people[2].token), http.StatusConflict, "this request cannot take more answers", "third answer")
	expectStatus(t, env.answer(open.Token, people[1].addr.ID, people[1].token), http.StatusOK, "changing an answer at the limit")
	expectStatus(t, env.request("PATCH", "/api/v1/shares/"+people[1].pass.ID+"/revoke", nil, people[1].token), http.StatusOK, "withdraw")
	expectStatus(t, env.answer(open.Token, people[2].addr.ID, people[2].token), http.StatusOK, "answer in the freed place")
	expectError(t, env.answer(open.Token, people[1].addr.ID, people[1].token), http.StatusConflict, "this request cannot take more answers", "answer again when full")

	// Reads count against the collector's month. At the limit nothing is read,
	// logged or counted.
	month := service.CurrentMonth()
	used := func() int {
		return env.queryInt(t, `SELECT COALESCE((SELECT resolutions FROM usage_records WHERE user_id = $1 AND month = $2), 0)`, collectorUser.ID, month)
	}
	answerPath := "/api/v1/requests/" + open.ID + "/answers/" + people[0].pass.ID
	exportPath := "/api/v1/requests/" + open.ID + "/export"
	expectStatus(t, env.request("GET", answerPath, nil, collector), http.StatusOK, "read")
	env.exec(t, `UPDATE usage_records SET resolutions = 49 WHERE user_id = $1 AND month = $2`, collectorUser.ID, month)

	// Two answers do not fit in the one resolution left: the export is all or nothing.
	expectStatus(t, env.request("GET", exportPath, nil, collector), http.StatusPaymentRequired, "export past the limit")
	if used() != 49 {
		t.Fatalf("a refused export consumed resolutions: %d", used())
	}
	expectStatus(t, env.request("GET", answerPath, nil, collector), http.StatusOK, "50th read")
	expectStatus(t, env.request("GET", answerPath, nil, collector), http.StatusPaymentRequired, "51st read")
	if used() != 50 {
		t.Fatalf("expected 50 resolutions, got %d", used())
	}
	if n := len(env.accessLogs(t, people[0].token, people[0].pass.ID)); n != 2 {
		t.Fatalf("expected 2 logged reads, got %d", n)
	}
	if n := env.queryInt(t, `SELECT access_count FROM shares WHERE id = $1`, people[0].pass.ID); n != 2 {
		t.Fatalf("expected access_count 2, got %d", n)
	}

	// A paid collector has neither cap.
	env.setPlan(t, collectorUser.ID, "pro")
	expectStatus(t, second(), http.StatusCreated, "second open request on pro")
	expectStatus(t, env.answer(open.Token, people[1].addr.ID, people[1].token), http.StatusOK, "third answer on pro")
	expectStatus(t, env.request("GET", exportPath, nil, collector), http.StatusOK, "export on pro")
	if used() != 53 {
		t.Fatalf("expected 53 resolutions after exporting 3 answers, got %d", used())
	}
}

func TestDeletingCollectorRevokesAnswers(t *testing.T) {
	env := setupTestEnv(t)
	collector, _ := env.registerUser(t, "leaving@example.com", "password123", "Leaving")
	guest, _ := env.registerUser(t, "staying@example.com", "password123", "Staying")
	home := env.createAddress(t, guest, homeAddress)
	req := env.createRequest(t, collector, model.CreateAddressRequestRequest{Title: "Club members", Scope: model.ScopeFull}).Request

	var pass model.Share
	w := env.answer(req.Token, home.ID, guest)
	expectStatus(t, w, http.StatusOK, "answer")
	decode(t, w, &pass)
	expectStatus(t, env.request("GET", "/api/v1/requests/"+req.ID+"/answers/"+pass.ID, nil, collector), http.StatusOK, "read")

	expectStatus(t, env.request("DELETE", "/api/v1/auth/me", model.DeleteAccountRequest{Password: "password123"}, collector), http.StatusNoContent, "delete account")

	var passes []model.Share
	decode(t, env.request("GET", "/api/v1/shares", nil, guest), &passes)
	if len(passes) != 1 || passes[0].Active || passes[0].HeldBy != "" {
		t.Fatalf("unexpected pass after the collector left: %+v", passes)
	}
	logs := env.accessLogs(t, guest, pass.ID)
	if len(logs) != 1 || logs[0].ReaderName != "Leaving" {
		t.Fatalf("the answerer's log lost the read: %+v", logs)
	}
}
