package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
)

var (
	ErrWebhookNotFound     = errors.New("webhook not found")
	ErrWebhookInvalidURL   = errors.New("invalid webhook url")
	ErrWebhookInvalidEvent = errors.New("unknown webhook event")
	ErrWebhookBlockedAddr  = errors.New("webhook destination is not a public address")
)

// webhookEvents are the event names a webhook can subscribe to.
var webhookEvents = map[string]bool{
	model.WebhookEventAccess:    true,
	model.WebhookEventScan:      true,
	model.WebhookEventDelivered: true,
}

// WebhookOptions relaxes the delivery guards for non-production use.
type WebhookOptions struct {
	// AllowInsecureHTTP permits http:// URLs (development only).
	AllowInsecureHTTP bool
	// AllowPrivateNetworks disables the SSRF address guard. It exists for
	// tests that deliver to a local listener and must never be set by the server.
	AllowPrivateNetworks bool
}

type WebhookService struct {
	db     *pgxpool.Pool
	client *http.Client
	opts   WebhookOptions
	wg     sync.WaitGroup
}

func NewWebhookService(db *pgxpool.Pool, opts WebhookOptions) *WebhookService {
	dialer := &net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}
	if !opts.AllowPrivateNetworks {
		// Control runs after DNS resolution, on the exact IP about to be
		// connected to, so a hostname that resolves (or re-resolves) to an
		// internal address cannot slip past the check.
		dialer.Control = func(network, address string, _ syscall.RawConn) error {
			return checkDialAddress(address)
		}
	}
	return &WebhookService{
		db:   db,
		opts: opts,
		client: &http.Client{
			Timeout: 10 * time.Second,
			Transport: &http.Transport{
				Proxy:                 nil, // never route webhook traffic through an ambient proxy
				DialContext:           dialer.DialContext,
				TLSHandshakeTimeout:   5 * time.Second,
				ResponseHeaderTimeout: 10 * time.Second,
				MaxIdleConns:          10,
				IdleConnTimeout:       30 * time.Second,
			},
			// Redirects are not followed: the registered URL is the destination.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

// blockedPrefixes are ranges that are never a legitimate webhook destination
// and that netip's classification helpers do not already cover.
var blockedPrefixes = func() []netip.Prefix {
	var out []netip.Prefix
	for _, p := range []string{
		"0.0.0.0/8",       // "this network"
		"100.64.0.0/10",   // carrier-grade NAT
		"192.0.0.0/24",    // IETF protocol assignments
		"192.0.2.0/24",    // documentation
		"198.18.0.0/15",   // benchmarking
		"198.51.100.0/24", // documentation
		"203.0.113.0/24",  // documentation
		"240.0.0.0/4",     // reserved, includes broadcast
		"64:ff9b::/96",    // NAT64, can map onto internal IPv4
		"64:ff9b:1::/48",  // local-use NAT64
		"2001:db8::/32",   // documentation
		"2002::/16",       // 6to4, embeds an IPv4 address
	} {
		out = append(out, netip.MustParsePrefix(p))
	}
	return out
}()

// isBlockedAddr reports whether ip is loopback, private, link-local (which
// includes the 169.254.169.254 cloud metadata address), CGNAT, multicast,
// unspecified or otherwise not a public unicast address.
func isBlockedAddr(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsValid() || ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsInterfaceLocalMulticast() ||
		ip.IsMulticast() {
		return true
	}
	for _, p := range blockedPrefixes {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

func checkDialAddress(address string) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return ErrWebhookBlockedAddr
	}
	// Drop an IPv6 zone ("fe80::1%en0") before parsing.
	if i := strings.IndexByte(host, '%'); i >= 0 {
		host = host[:i]
	}
	ip, err := netip.ParseAddr(host)
	if err != nil || isBlockedAddr(ip) {
		return fmt.Errorf("%w: %s", ErrWebhookBlockedAddr, host)
	}
	return nil
}

// ValidateURL checks a webhook URL when it is registered and again before
// every delivery: https only (http allowed in development), no credentials
// in the URL, and no literal internal address. Hostnames are additionally
// checked at dial time, after DNS resolution.
func (s *WebhookService) ValidateURL(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return ErrWebhookInvalidURL
	}
	switch u.Scheme {
	case "https":
	case "http":
		if !s.opts.AllowInsecureHTTP {
			return fmt.Errorf("%w: must use https", ErrWebhookInvalidURL)
		}
	default:
		return fmt.Errorf("%w: must use https", ErrWebhookInvalidURL)
	}
	host := u.Hostname()
	if host == "" || u.User != nil {
		return ErrWebhookInvalidURL
	}
	if s.opts.AllowPrivateNetworks {
		return nil
	}
	lower := strings.TrimSuffix(strings.ToLower(host), ".")
	if lower == "localhost" || strings.HasSuffix(lower, ".localhost") || strings.HasSuffix(lower, ".internal") || strings.HasSuffix(lower, ".local") {
		return fmt.Errorf("%w: %s", ErrWebhookBlockedAddr, host)
	}
	if ip, err := netip.ParseAddr(host); err == nil && isBlockedAddr(ip) {
		return fmt.Errorf("%w: %s", ErrWebhookBlockedAddr, host)
	}
	return nil
}

func (s *WebhookService) Create(ctx context.Context, userID string, req model.CreateWebhookRequest) (*model.Webhook, error) {
	req.URL = strings.TrimSpace(req.URL)
	if err := s.ValidateURL(req.URL); err != nil {
		return nil, err
	}

	events := req.Events
	if len(events) == 0 {
		events = []string{model.WebhookEventAccess}
	}
	for _, e := range events {
		if !webhookEvents[e] {
			return nil, fmt.Errorf("%w: %q", ErrWebhookInvalidEvent, e)
		}
	}

	// Generate webhook signing secret
	secret, err := generateToken()
	if err != nil {
		return nil, err
	}

	var wh model.Webhook
	err = s.db.QueryRow(ctx,
		`INSERT INTO webhooks (user_id, url, secret, events)
		 VALUES ($1, $2, $3, $4)
		 RETURNING id, user_id, url, secret, events, active, failure_count, last_triggered_at, created_at`,
		userID, req.URL, secret, events,
	).Scan(&wh.ID, &wh.UserID, &wh.URL, &wh.Secret, &wh.Events, &wh.Active, &wh.FailureCount, &wh.LastTriggeredAt, &wh.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &wh, nil
}

// List returns the user's webhooks. The signing secret is shown once, by
// Create, and is not part of the list.
func (s *WebhookService) List(ctx context.Context, userID string) ([]model.Webhook, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, user_id, url, events, active, failure_count, last_triggered_at, created_at
		 FROM webhooks WHERE user_id = $1 ORDER BY created_at DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var webhooks []model.Webhook
	for rows.Next() {
		var wh model.Webhook
		if err := rows.Scan(&wh.ID, &wh.UserID, &wh.URL, &wh.Events, &wh.Active, &wh.FailureCount, &wh.LastTriggeredAt, &wh.CreatedAt); err != nil {
			return nil, err
		}
		webhooks = append(webhooks, wh)
	}
	if webhooks == nil {
		webhooks = []model.Webhook{}
	}
	return webhooks, nil
}

func (s *WebhookService) Delete(ctx context.Context, userID, webhookID string) error {
	result, err := s.db.Exec(ctx, `DELETE FROM webhooks WHERE id = $1 AND user_id = $2`, webhookID, userID)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrWebhookNotFound
	}
	return nil
}

// ListDeliveries returns the most recent delivery attempts of a webhook the
// user owns, newest first, without payloads or response bodies.
func (s *WebhookService) ListDeliveries(ctx context.Context, userID, webhookID string, limit int) ([]model.WebhookDelivery, error) {
	var owned bool
	err := s.db.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM webhooks WHERE id = $1 AND user_id = $2)`, webhookID, userID,
	).Scan(&owned)
	if err != nil && !isInvalidInput(err) {
		return nil, err
	}
	if !owned {
		return nil, ErrWebhookNotFound
	}

	// A status code of 0 is how an attempt that got no HTTP response is stored.
	rows, err := s.db.Query(ctx,
		`SELECT id, event, NULLIF(status_code, 0), success, attempted_at
		 FROM webhook_deliveries WHERE webhook_id = $1
		 ORDER BY attempted_at DESC, id DESC LIMIT $2`,
		webhookID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	deliveries := []model.WebhookDelivery{}
	for rows.Next() {
		var d model.WebhookDelivery
		if err := rows.Scan(&d.ID, &d.Event, &d.StatusCode, &d.Success, &d.AttemptedAt); err != nil {
			return nil, err
		}
		deliveries = append(deliveries, d)
	}
	return deliveries, rows.Err()
}

// Dispatch sends an event to every active webhook of the share owner that
// subscribed to it. It returns immediately; deliveries run in the background
// and can be awaited with Wait.
func (s *WebhookService) Dispatch(ownerID, event string, data interface{}) {
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		s.dispatch(ownerID, event, data)
	}()
}

// Wait blocks until every in-flight dispatch has finished (shutdown, tests).
func (s *WebhookService) Wait() { s.wg.Wait() }

func (s *WebhookService) dispatch(ownerID, event string, data interface{}) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	rows, err := s.db.Query(ctx,
		`SELECT id, url, secret FROM webhooks
		 WHERE user_id = $1 AND active = TRUE AND $2 = ANY(events)`,
		ownerID, event,
	)
	if err != nil {
		log.Printf("webhook dispatch (%s): %v", event, err)
		return
	}
	type target struct{ id, url, secret string }
	var targets []target
	for rows.Next() {
		var t target
		if err := rows.Scan(&t.id, &t.url, &t.secret); err != nil {
			log.Printf("webhook dispatch (%s): %v", event, err)
			continue
		}
		targets = append(targets, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		log.Printf("webhook dispatch (%s): %v", event, err)
	}
	if len(targets) == 0 {
		return
	}

	body, err := json.Marshal(model.WebhookEvent{Event: event, Timestamp: time.Now().UTC(), Data: data})
	if err != nil {
		log.Printf("webhook dispatch (%s): %v", event, err)
		return
	}

	var wg sync.WaitGroup
	for _, t := range targets {
		wg.Add(1)
		go func(t target) {
			defer wg.Done()
			s.deliver(t.id, t.url, t.secret, event, body)
		}(t)
	}
	wg.Wait()
}

func (s *WebhookService) deliver(webhookID, url, secret, event string, body []byte) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Re-validated on every delivery: webhooks registered before the guard
	// existed may still point at http:// or internal URLs.
	if err := s.ValidateURL(url); err != nil {
		s.recordDelivery(webhookID, event, body, 0, err.Error(), false)
		s.incrementFailure(webhookID)
		return
	}

	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		s.recordDelivery(webhookID, event, body, 0, err.Error(), false)
		s.incrementFailure(webhookID)
		return
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-AddrPass-Event", event)
	if secret != "" {
		sig := computeSignature(body, secret)
		req.Header.Set("X-AddrPass-Signature", sig)
	}

	resp, err := s.client.Do(req)
	if err != nil {
		s.recordDelivery(webhookID, event, body, 0, err.Error(), false)
		s.incrementFailure(webhookID)
		return
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	success := resp.StatusCode >= 200 && resp.StatusCode < 300

	s.recordDelivery(webhookID, event, body, resp.StatusCode, string(respBody), success)

	if success {
		s.resetFailure(webhookID)
	} else {
		s.incrementFailure(webhookID)
	}
}

func (s *WebhookService) recordDelivery(webhookID, event string, payload []byte, statusCode int, responseBody string, success bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = s.db.Exec(ctx,
		`INSERT INTO webhook_deliveries (webhook_id, event, payload, status_code, response_body, success)
		 VALUES ($1, $2, $3, $4, $5, $6)`,
		webhookID, event, payload, statusCode, responseBody, success,
	)
	_, _ = s.db.Exec(ctx, `UPDATE webhooks SET last_triggered_at = NOW() WHERE id = $1`, webhookID)
}

func (s *WebhookService) incrementFailure(webhookID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Auto-disable after 10 consecutive failures
	_, _ = s.db.Exec(ctx,
		`UPDATE webhooks SET failure_count = failure_count + 1,
		 active = CASE WHEN failure_count + 1 >= 10 THEN FALSE ELSE active END
		 WHERE id = $1`, webhookID)
}

func (s *WebhookService) resetFailure(webhookID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = s.db.Exec(ctx, `UPDATE webhooks SET failure_count = 0 WHERE id = $1`, webhookID)
}

func computeSignature(payload []byte, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(payload)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}
