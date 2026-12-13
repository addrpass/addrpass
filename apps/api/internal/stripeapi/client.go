// Package stripeapi is the small part of Stripe's REST API that AddrPass
// uses: customers, Checkout and customer-portal sessions, subscriptions, and
// the catalogue calls of cmd/stripe-setup. Every request pins the API version,
// so the shape of a response does not move when the account's default does.
package stripeapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	// APIVersion is sent with every request.
	APIVersion = "2024-12-18.acacia"
	// DefaultBase is Stripe's API. Tests point the client at a stand-in.
	DefaultBase = "https://api.stripe.com"
)

// Client calls Stripe with one secret or restricted key.
type Client struct {
	key  string
	base string
	http *http.Client
}

// New returns a client for the key. base may be empty for Stripe itself.
func New(key, base string) *Client {
	if base == "" {
		base = DefaultBase
	}
	return &Client{key: key, base: strings.TrimRight(base, "/"), http: &http.Client{Timeout: 8 * time.Second}}
}

// Live reports whether the key acts on real money.
func (c *Client) Live() bool { return IsLiveKey(c.key) }

// IsLiveKey reports whether a secret (sk_) or restricted (rk_) key is a live one.
func IsLiveKey(key string) bool {
	return strings.HasPrefix(key, "sk_live_") || strings.HasPrefix(key, "rk_live_")
}

// IsTestKey reports whether a key belongs to test mode or a sandbox.
func IsTestKey(key string) bool {
	return strings.HasPrefix(key, "sk_test_") || strings.HasPrefix(key, "rk_test_")
}

// Error is a refusal from Stripe.
type Error struct {
	Status  int
	Type    string `json:"type"`
	Code    string `json:"code"`
	Message string `json:"message"`
	Param   string `json:"param"`
}

func (e *Error) Error() string {
	return fmt.Sprintf("stripe: %d %s %s: %s", e.Status, e.Type, e.Code, e.Message)
}

// IsNotFound reports whether Stripe answered that the object does not exist.
func IsNotFound(err error) bool {
	var se *Error
	return errors.As(err, &se) && se.Status == http.StatusNotFound
}

// Do sends one request. form may be nil. idempotencyKey may be empty; with a
// key Stripe answers a repeated request with the first result instead of
// acting twice. out may be nil.
func (c *Client) Do(ctx context.Context, method, path string, form url.Values, idempotencyKey string, out any) error {
	target := c.base + path
	var body io.Reader
	if method == http.MethodGet || method == http.MethodDelete {
		if len(form) > 0 {
			target += "?" + form.Encode()
		}
	} else {
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.key)
	req.Header.Set("Stripe-Version", APIVersion)
	if body != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if idempotencyKey != "" {
		req.Header.Set("Idempotency-Key", idempotencyKey)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("stripe: %s %s: %w", method, path, err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return fmt.Errorf("stripe: %s %s: %w", method, path, err)
	}
	if res.StatusCode >= 300 {
		var wrapped struct {
			Error Error `json:"error"`
		}
		_ = json.Unmarshal(raw, &wrapped)
		wrapped.Error.Status = res.StatusCode
		if wrapped.Error.Message == "" {
			wrapped.Error.Message = http.StatusText(res.StatusCode)
		}
		return &wrapped.Error
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(raw, out)
}

// Price is one price of a product.
type Price struct {
	ID         string            `json:"id"`
	Product    string            `json:"product"`
	Active     bool              `json:"active"`
	Currency   string            `json:"currency"`
	UnitAmount int64             `json:"unit_amount"`
	LookupKey  string            `json:"lookup_key"`
	Nickname   string            `json:"nickname"`
	Metadata   map[string]string `json:"metadata"`
	Recurring  *struct {
		Interval string `json:"interval"`
	} `json:"recurring"`
}

// Interval is "month" or "year", or empty for a one-off price.
func (p Price) Interval() string {
	if p.Recurring == nil {
		return ""
	}
	return p.Recurring.Interval
}

// Subscription is the part of a subscription AddrPass reads.
type Subscription struct {
	ID                string            `json:"id"`
	Customer          string            `json:"customer"`
	Status            string            `json:"status"`
	CancelAtPeriodEnd bool              `json:"cancel_at_period_end"`
	CurrentPeriodEnd  int64             `json:"current_period_end"`
	Created           int64             `json:"created"`
	Metadata          map[string]string `json:"metadata"`
	Items             struct {
		Data []struct {
			Price            Price `json:"price"`
			CurrentPeriodEnd int64 `json:"current_period_end"`
		} `json:"data"`
	} `json:"items"`
}

// PeriodEnd is when the paid period ends. Newer API versions carry it on the
// item instead of the subscription.
func (s Subscription) PeriodEnd() time.Time {
	end := s.CurrentPeriodEnd
	if end == 0 && len(s.Items.Data) > 0 {
		end = s.Items.Data[0].CurrentPeriodEnd
	}
	if end == 0 {
		return time.Time{}
	}
	return time.Unix(end, 0).UTC()
}

type list[T any] struct {
	Data    []T  `json:"data"`
	HasMore bool `json:"has_more"`
}

// CreateCustomer makes the customer a user pays as. The idempotency key makes
// two simultaneous first checkouts of one user end with one customer.
func (c *Client) CreateCustomer(ctx context.Context, userID, email, name string) (string, error) {
	form := url.Values{"email": {email}, "metadata[addrpass_user_id]": {userID}}
	if name != "" {
		form.Set("name", name)
	}
	var out struct {
		ID string `json:"id"`
	}
	err := c.Do(ctx, http.MethodPost, "/v1/customers", form, "addrpass-customer-"+userID, &out)
	return out.ID, err
}

// CheckoutParams describes one subscription checkout.
type CheckoutParams struct {
	Customer     string
	UserID       string
	Price        string
	SuccessURL   string
	CancelURL    string
	AutomaticTax bool
}

// CreateCheckoutSession returns the address of a hosted payment page.
func (c *Client) CreateCheckoutSession(ctx context.Context, p CheckoutParams) (string, error) {
	form := url.Values{
		"mode":                       {"subscription"},
		"customer":                   {p.Customer},
		"client_reference_id":        {p.UserID},
		"line_items[0][price]":       {p.Price},
		"line_items[0][quantity]":    {"1"},
		"success_url":                {p.SuccessURL},
		"cancel_url":                 {p.CancelURL},
		"allow_promotion_codes":      {"true"},
		"billing_address_collection": {"required"},
		"metadata[addrpass_user_id]": {p.UserID},
		"subscription_data[metadata][addrpass_user_id]": {p.UserID},
	}
	if p.AutomaticTax {
		form.Set("automatic_tax[enabled]", "true")
		form.Set("tax_id_collection[enabled]", "true")
		form.Set("customer_update[address]", "auto")
		form.Set("customer_update[name]", "auto")
	}
	var out struct {
		URL string `json:"url"`
	}
	if err := c.Do(ctx, http.MethodPost, "/v1/checkout/sessions", form, "", &out); err != nil {
		return "", err
	}
	if out.URL == "" {
		return "", errors.New("stripe: checkout session has no url")
	}
	return out.URL, nil
}

// CreatePortalSession returns the address of the customer portal, where a
// subscriber changes plan, card or cancels. configuration may be empty for
// the account's default.
func (c *Client) CreatePortalSession(ctx context.Context, customer, returnURL, configuration string) (string, error) {
	form := url.Values{"customer": {customer}, "return_url": {returnURL}}
	if configuration != "" {
		form.Set("configuration", configuration)
	}
	var out struct {
		URL string `json:"url"`
	}
	if err := c.Do(ctx, http.MethodPost, "/v1/billing_portal/sessions", form, "", &out); err != nil {
		return "", err
	}
	if out.URL == "" {
		return "", errors.New("stripe: portal session has no url")
	}
	return out.URL, nil
}

// GetSubscription reads a subscription as it is now.
func (c *Client) GetSubscription(ctx context.Context, id string) (*Subscription, error) {
	var out Subscription
	if err := c.Do(ctx, http.MethodGet, "/v1/subscriptions/"+url.PathEscape(id), nil, "", &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// ListSubscriptions returns a customer's subscriptions in every state, newest first.
func (c *Client) ListSubscriptions(ctx context.Context, customer string) ([]Subscription, error) {
	var out list[Subscription]
	form := url.Values{"customer": {customer}, "status": {"all"}, "limit": {"20"}}
	if err := c.Do(ctx, http.MethodGet, "/v1/subscriptions", form, "", &out); err != nil {
		return nil, err
	}
	return out.Data, nil
}

// CancelSubscription ends a subscription now. One that is already gone is not an error.
func (c *Client) CancelSubscription(ctx context.Context, id string) error {
	err := c.Do(ctx, http.MethodDelete, "/v1/subscriptions/"+url.PathEscape(id), nil, "", nil)
	if IsNotFound(err) {
		return nil
	}
	return err
}

// PricesByLookupKey returns the active price behind each lookup key.
func (c *Client) PricesByLookupKey(ctx context.Context, keys ...string) (map[string]Price, error) {
	form := url.Values{"active": {"true"}, "limit": {"100"}}
	for _, k := range keys {
		form.Add("lookup_keys[]", k)
	}
	var out list[Price]
	if err := c.Do(ctx, http.MethodGet, "/v1/prices", form, "", &out); err != nil {
		return nil, err
	}
	found := make(map[string]Price, len(out.Data))
	for _, p := range out.Data {
		found[p.LookupKey] = p
	}
	return found, nil
}
