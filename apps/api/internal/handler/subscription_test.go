package handler_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/config"
	"github.com/addrpass/addrpass/apps/api/internal/router"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
	"github.com/addrpass/addrpass/apps/api/internal/stripetest"
)

// billingEnv is the API joined to the stand-in Stripe.
type billingEnv struct {
	*testEnv
	stripe *stripetest.Fake
}

func setupBilling(t *testing.T) *billingEnv {
	t.Helper()
	fake := stripetest.New()
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	fake.PublicURL = srv.URL

	env := setupTestEnvCfg(t, router.Options{}, func(cfg *config.Config) {
		cfg.Stripe = config.StripeConfig{SecretKey: stripetest.Key, WebhookSecret: stripetest.WebhookSecret, APIBase: srv.URL, AutomaticTax: true}
	})
	b := &billingEnv{testEnv: env, stripe: fake}
	fake.Deliver = func(payload []byte, signature string) {
		if w := b.webhook(payload, signature); w.Code != http.StatusOK {
			t.Errorf("webhook answered %d: %s", w.Code, w.Body.String())
		}
	}
	return b
}

func (b *billingEnv) webhook(payload []byte, signature string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/api/v1/stripe/webhook", bytes.NewReader(payload))
	req.Header.Set(stripeapi.SignatureHeader, signature)
	w := httptest.NewRecorder()
	b.router.ServeHTTP(w, req)
	return w
}

// buy starts a checkout and pays it. It returns the subscription id.
func (b *billingEnv) buy(t *testing.T, token, plan, interval string) string {
	t.Helper()
	w := b.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": plan, "interval": interval}, token)
	expectStatus(t, w, http.StatusOK, "checkout")
	var out struct {
		URL string `json:"url"`
	}
	decode(t, w, &out)
	if !strings.Contains(out.URL, "/pay/cs_test_") {
		t.Fatalf("checkout url = %q", out.URL)
	}
	sub, err := b.stripe.Pay(out.URL[strings.LastIndex(out.URL, "/")+1:])
	if err != nil {
		t.Fatal(err)
	}
	return sub
}

type usageView struct {
	Plan             string `json:"plan"`
	ResolutionsLimit int    `json:"resolutions_limit"`
	BillingAvailable bool   `json:"billing_available"`
	Subscription     struct {
		Status            string     `json:"status"`
		Interval          string     `json:"interval"`
		CurrentPeriodEnd  *time.Time `json:"current_period_end"`
		CancelAtPeriodEnd bool       `json:"cancel_at_period_end"`
		HasCustomer       bool       `json:"has_customer"`
	} `json:"subscription"`
}

func (e *testEnv) usageView(t *testing.T, token string) usageView {
	t.Helper()
	w := e.request("GET", "/api/v1/billing/usage", nil, token)
	expectStatus(t, w, http.StatusOK, "usage")
	var u usageView
	decode(t, w, &u)
	return u
}

func TestCheckoutPutsTheAccountOnThePlan(t *testing.T) {
	b := setupBilling(t)
	token, _ := b.registerUser(t, "buyer@example.com", "password123", "Buyer")

	before := b.usageView(t, token)
	if before.Plan != "free" || !before.BillingAvailable || before.Subscription.HasCustomer {
		t.Fatalf("before buying: %+v", before)
	}
	expectStatus(t, b.request("POST", "/api/v1/billing/portal", nil, token), http.StatusConflict, "portal without a purchase")
	expectStatus(t, b.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": "enterprise"}, token), http.StatusBadRequest, "plan not for sale")
	expectStatus(t, b.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": "pro", "interval": "week"}, token), http.StatusBadRequest, "unknown interval")
	expectStatus(t, b.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": "pro"}, ""), http.StatusUnauthorized, "checkout signed out")

	b.buy(t, token, "pro", "year")

	u := b.usageView(t, token)
	if u.Plan != "pro" || u.ResolutionsLimit != 1000 {
		t.Fatalf("after buying: plan %q, limit %d", u.Plan, u.ResolutionsLimit)
	}
	s := u.Subscription
	if s.Status != "active" || s.Interval != "year" || s.CancelAtPeriodEnd || !s.HasCustomer || s.CurrentPeriodEnd == nil || time.Until(*s.CurrentPeriodEnd) < 300*24*time.Hour {
		t.Fatalf("subscription: %+v", s)
	}
	if n := b.queryInt(t, `SELECT COUNT(*) FROM billing_events WHERE event_type = 'plan_changed'`); n != 1 {
		t.Fatalf("plan changes logged = %d, want 1", n)
	}

	// A subscriber changes plan in the portal; a second checkout is refused.
	expectStatus(t, b.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": "business"}, token), http.StatusConflict, "second checkout")
	w := b.request("POST", "/api/v1/billing/portal", nil, token)
	expectStatus(t, w, http.StatusOK, "portal")
	if !strings.Contains(w.Body.String(), "/portal/cus_") {
		t.Fatalf("portal url: %s", w.Body.String())
	}
}

func TestWebhookChecksTheSignatureAndHandlesAnEventOnce(t *testing.T) {
	b := setupBilling(t)
	token, _ := b.registerUser(t, "buyer@example.com", "password123", "Buyer")
	sub := b.buy(t, token, "pro", "month")

	// The event that ends the subscription, captured instead of delivered.
	deliver := b.stripe.Deliver
	b.stripe.Deliver = nil
	payload, signature, err := b.stripe.Change(sub, "canceled", nil, "")
	if err != nil {
		t.Fatal(err)
	}
	b.stripe.Deliver = deliver

	for name, sig := range map[string]string{
		"no signature":     "",
		"another secret":   stripeapi.Sign(payload, "whsec_someone_else", time.Now()),
		"an old signature": stripeapi.Sign(payload, stripetest.WebhookSecret, time.Now().Add(-time.Hour)),
	} {
		expectStatus(t, b.webhook(payload, sig), http.StatusBadRequest, name)
	}
	tampered := bytes.Replace(payload, []byte(`"canceled"`), []byte(`"active"`), 1)
	expectStatus(t, b.webhook(tampered, signature), http.StatusBadRequest, "a changed body")
	if u := b.usageView(t, token); u.Plan != "pro" {
		t.Fatalf("plan after refused events = %q, want pro", u.Plan)
	}

	// A live-mode event never reaches a server that runs on a test key.
	var ev map[string]any
	_ = json.Unmarshal(payload, &ev)
	ev["livemode"] = true
	live, _ := json.Marshal(ev)
	expectStatus(t, b.webhook(live, stripeapi.Sign(live, stripetest.WebhookSecret, time.Now())), http.StatusBadRequest, "live event on a test server")

	for i := 0; i < 3; i++ {
		expectStatus(t, b.webhook(payload, signature), http.StatusOK, "the real event")
	}
	if u := b.usageView(t, token); u.Plan != "free" || u.ResolutionsLimit != 250 || u.Subscription.Status != "canceled" {
		t.Fatalf("after cancellation: %+v", u)
	}
	if n := b.queryInt(t, `SELECT COUNT(*) FROM billing_events WHERE event_type = 'plan_changed'`); n != 2 {
		t.Fatalf("plan changes logged = %d, want 2 (bought, ended)", n)
	}

	// Events this server has no use for are acknowledged, so Stripe stops sending them.
	other := []byte(`{"id":"evt_other","type":"charge.refunded","livemode":false,"data":{"object":{"id":"ch_1"}}}`)
	expectStatus(t, b.webhook(other, stripeapi.Sign(other, stripetest.WebhookSecret, time.Now())), http.StatusOK, "unused event type")
}

func TestSubscriptionChangesFollowStripeWhateverTheOrder(t *testing.T) {
	b := setupBilling(t)
	token, _ := b.registerUser(t, "buyer@example.com", "password123", "Buyer")
	first := b.buy(t, token, "pro", "month")

	// Cancelled in the portal: the plan stays until the paid period ends.
	yes := true
	stale, staleSig, _ := b.stripe.Change(first, "", &yes, "")
	if u := b.usageView(t, token); u.Plan != "pro" || !u.Subscription.CancelAtPeriodEnd {
		t.Fatalf("after cancel at period end: %+v", u)
	}

	// A failed renewal keeps the plan while Stripe retries the card.
	b.stripe.Change(first, "past_due", nil, "")
	if u := b.usageView(t, token); u.Plan != "pro" || u.Subscription.Status != "past_due" {
		t.Fatalf("past due: %+v", u)
	}

	// Moved to Business in the portal.
	b.stripe.Change(first, "active", nil, "price_addrpass_business_monthly")
	if u := b.usageView(t, token); u.Plan != "business" || u.ResolutionsLimit != 10000 {
		t.Fatalf("after switching plan: %+v", u)
	}

	// The period ends.
	b.stripe.Change(first, "canceled", nil, "")
	if u := b.usageView(t, token); u.Plan != "free" {
		t.Fatalf("after the end: %+v", u)
	}

	// An earlier event arrives late. The account is set from what Stripe holds now, not from the event.
	expectStatus(t, b.webhook(stale, staleSig), http.StatusOK, "late event")
	if u := b.usageView(t, token); u.Plan != "free" {
		t.Fatalf("a late event brought the plan back: %+v", u)
	}

	// They buy again. News about the ended subscription does not touch the new one.
	second := b.buy(t, token, "pro", "month")
	if second == first {
		t.Fatal("expected a new subscription")
	}
	b.stripe.Change(first, "canceled", nil, "")
	if u := b.usageView(t, token); u.Plan != "pro" || u.Subscription.Status != "active" {
		t.Fatalf("the old subscription's end took the new plan: %+v", u)
	}

	// Unpaid after the retries: the plan goes.
	b.stripe.Change(second, "unpaid", nil, "")
	if u := b.usageView(t, token); u.Plan != "free" {
		t.Fatalf("unpaid: %+v", u)
	}
}

func TestSubscriptionsOfOtherProductsAreLeftAlone(t *testing.T) {
	b := setupBilling(t)
	token, user := b.registerUser(t, "buyer@example.com", "password123", "Buyer")

	// The same person pays for another product of the same Stripe account.
	b.exec(t, `UPDATE users SET stripe_customer_id = 'cus_shared' WHERE id = $1`, user.ID)
	foreign := b.stripe.AddForeign("cus_shared")
	b.stripe.Change(foreign, "active", nil, "")
	if u := b.usageView(t, token); u.Plan != "free" || u.Subscription.Status != "" {
		t.Fatalf("another product's subscription changed the account: %+v", u)
	}
	expectStatus(t, b.request("POST", "/api/v1/billing/refresh", nil, token), http.StatusOK, "refresh")
	if u := b.usageView(t, token); u.Plan != "free" {
		t.Fatalf("refresh took another product's subscription: %+v", u)
	}

	// It does not stand in the way of buying AddrPass, and deleting the account does not cancel it.
	b.buy(t, token, "pro", "month")
	if u := b.usageView(t, token); u.Plan != "pro" {
		t.Fatalf("plan = %q", u.Plan)
	}
	expectStatus(t, b.request("DELETE", "/api/v1/auth/me", map[string]string{"password": "password123"}, token), http.StatusNoContent, "delete account")
	if st := b.stripe.Status(foreign); st != "active" {
		t.Fatalf("the other product's subscription is %q, want active", st)
	}
}

func TestRefreshRecoversAPaymentWhoseWebhookWasLost(t *testing.T) {
	b := setupBilling(t)
	token, _ := b.registerUser(t, "buyer@example.com", "password123", "Buyer")

	b.stripe.Deliver = nil // Stripe's events do not arrive
	b.buy(t, token, "business", "month")
	if u := b.usageView(t, token); u.Plan != "free" {
		t.Fatalf("plan = %q before anything told the server", u.Plan)
	}

	w := b.request("POST", "/api/v1/billing/refresh", nil, token)
	expectStatus(t, w, http.StatusOK, "refresh")
	var u usageView
	decode(t, w, &u)
	if u.Plan != "business" || u.Subscription.Status != "active" {
		t.Fatalf("after refresh: %+v", u)
	}
	// Nor is a second subscription sold on top of the one the server did not know about.
	b.exec(t, `UPDATE users SET plan = 'free', subscription_status = NULL, stripe_subscription_id = NULL`)
	expectStatus(t, b.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": "pro"}, token), http.StatusConflict, "checkout with a subscription the server lost")
	if u := b.usageView(t, token); u.Plan != "business" {
		t.Fatalf("plan = %q after the refused checkout", u.Plan)
	}
}

func TestDeletingAnAccountEndsItsSubscription(t *testing.T) {
	b := setupBilling(t)
	token, _ := b.registerUser(t, "buyer@example.com", "password123", "Buyer")
	sub := b.buy(t, token, "pro", "year")

	// While Stripe cannot be reached the account is kept: deleting it would leave a subscription nobody can cancel.
	b.stripe.Down = true
	expectStatus(t, b.request("DELETE", "/api/v1/auth/me", map[string]string{"password": "password123"}, token), http.StatusBadGateway, "delete while Stripe is down")
	if n := b.queryInt(t, `SELECT COUNT(*) FROM users`); n != 1 {
		t.Fatal("the account was deleted although its subscription still runs")
	}
	b.stripe.Down = false

	expectStatus(t, b.request("DELETE", "/api/v1/auth/me", map[string]string{"password": "wrong-password"}, token), http.StatusUnauthorized, "wrong password")
	if st := b.stripe.Status(sub); st != "active" {
		t.Fatalf("a wrong password cancelled the subscription (%s)", st)
	}

	expectStatus(t, b.request("DELETE", "/api/v1/auth/me", map[string]string{"password": "password123"}, token), http.StatusNoContent, "delete account")
	if st := b.stripe.Status(sub); st != "canceled" {
		t.Fatalf("subscription is %q after the account was deleted", st)
	}
	if n := b.queryInt(t, `SELECT COUNT(*) FROM users`); n != 0 {
		t.Fatal("the account is still there")
	}
}

func TestASubscriptionWithoutAnAccountIsCancelled(t *testing.T) {
	b := setupBilling(t)
	token, user := b.registerUser(t, "buyer@example.com", "password123", "Buyer")
	sub := b.buy(t, token, "pro", "month")

	// The account disappears without the subscription being ended (an operator removes the row).
	b.exec(t, `DELETE FROM billing_events`)
	b.exec(t, `DELETE FROM users WHERE id = $1`, user.ID)
	b.stripe.Change(sub, "active", nil, "")
	if st := b.stripe.Status(sub); st != "canceled" {
		t.Fatalf("subscription without an account is %q, want canceled", st)
	}
}

func TestWithoutAStripeKeyNothingCanBeBought(t *testing.T) {
	env := setupTestEnv(t)
	token, _ := env.registerUser(t, "buyer@example.com", "password123", "Buyer")
	if u := env.usageView(t, token); u.BillingAvailable {
		t.Fatal("billing reported as available without a key")
	}
	expectStatus(t, env.request("POST", "/api/v1/billing/checkout", map[string]string{"plan": "pro"}, token), http.StatusServiceUnavailable, "checkout")
	expectStatus(t, env.request("POST", "/api/v1/billing/portal", nil, token), http.StatusServiceUnavailable, "portal")
	expectStatus(t, env.request("POST", "/api/v1/billing/refresh", nil, token), http.StatusOK, "refresh")
	body := []byte(`{"id":"evt_1","type":"customer.subscription.updated","data":{"object":{"id":"sub_1"}}}`)
	req := httptest.NewRequest("POST", "/api/v1/stripe/webhook", bytes.NewReader(body))
	w := httptest.NewRecorder()
	env.router.ServeHTTP(w, req)
	expectStatus(t, w, http.StatusServiceUnavailable, "webhook")
	expectStatus(t, env.request("DELETE", "/api/v1/auth/me", map[string]string{"password": "password123"}, token), http.StatusNoContent, "delete account")
}
