package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
)

// PlanMetadataKey is the price metadata that names the AddrPass plan a
// Stripe price sells. The Stripe account is shared with other products: a
// subscription without it is not ours and is left alone.
const PlanMetadataKey = "addrpass_plan"

// UserMetadataKey is the metadata that ties a Stripe object to an account.
const UserMetadataKey = "addrpass_user_id"

// PaidPlan is one plan sold through Stripe.
type PaidPlan struct {
	Plan         string
	Name         string
	Description  string
	MonthlyCents int64
	YearlyCents  int64 // ten months: two months free
}

// PaidPlans is the catalogue. cmd/stripe-setup creates it in Stripe; the
// pricing page and /api/v1/plans state the same numbers.
var PaidPlans = []PaidPlan{
	{Plan: "pro", Name: "AddrPass Pro", Description: "Unlimited addresses and passes · 1,000 resolutions a month · webhooks · API keys", MonthlyCents: 900, YearlyCents: 9000},
	{Plan: "business", Name: "AddrPass Business", Description: "10,000 resolutions a month · checkout consent · carriers · labels and scans", MonthlyCents: 4900, YearlyCents: 49000},
}

// PriceLookupKey names the Stripe price of a plan and interval ("month" or "year").
func PriceLookupKey(plan, interval string) string {
	return "addrpass_" + plan + "_" + interval + "ly"
}

func paidPlan(plan string) (PaidPlan, bool) {
	for _, p := range PaidPlans {
		if p.Plan == plan {
			return p, true
		}
	}
	return PaidPlan{}, false
}

var (
	// ErrBillingOff means the server has no Stripe key: nothing can be bought.
	ErrBillingOff = errors.New("billing is not configured")
	// ErrUnknownPlan means the plan or interval is not for sale.
	ErrUnknownPlan = errors.New("unknown plan or interval")
	// ErrAlreadySubscribed means the account has a subscription; it is changed
	// in the customer portal, not bought again.
	ErrAlreadySubscribed = errors.New("already subscribed")
	// ErrNoCustomer means the account never started a purchase.
	ErrNoCustomer = errors.New("no billing account")
)

// SubscriptionOptions configure the link to Stripe.
type SubscriptionOptions struct {
	WebhookSecret       string
	PortalConfiguration string
	AutomaticTax        bool
	WebURL              string
}

// SubscriptionService sells the paid plans through Stripe and keeps each
// account's plan in step with its subscription.
//
// Stripe is the source of truth. A webhook event is only a signal: the
// subscription is read again from Stripe and the account is set from that, so
// events that arrive late, twice or out of order end in the same state.
type SubscriptionService struct {
	db   *pgxpool.Pool
	api  *stripeapi.Client // nil when billing is off
	opts SubscriptionOptions

	mu       sync.Mutex
	prices   map[string]stripeapi.Price
	pricesAt time.Time
}

func NewSubscriptionService(db *pgxpool.Pool, api *stripeapi.Client, opts SubscriptionOptions) *SubscriptionService {
	opts.WebURL = strings.TrimRight(opts.WebURL, "/")
	return &SubscriptionService{db: db, api: api, opts: opts}
}

// Enabled reports whether plans can be bought on this server.
func (s *SubscriptionService) Enabled() bool { return s.api != nil }

// SubscriptionState is what an account's billing looks like to its owner.
type SubscriptionState struct {
	Status            string     `json:"status,omitempty"`
	Interval          string     `json:"interval,omitempty"`
	CurrentPeriodEnd  *time.Time `json:"current_period_end,omitempty"`
	CancelAtPeriodEnd bool       `json:"cancel_at_period_end"`
	// HasCustomer is true once the account has started a purchase: it can open the portal.
	HasCustomer bool `json:"has_customer"`
}

// State reads the stored subscription of an account.
func (s *SubscriptionService) State(ctx context.Context, userID string) (*SubscriptionState, error) {
	var st SubscriptionState
	var status, interval *string
	err := s.db.QueryRow(ctx,
		`SELECT subscription_status, plan_interval, current_period_end, cancel_at_period_end, stripe_customer_id IS NOT NULL
		   FROM users WHERE id = $1`, userID,
	).Scan(&status, &interval, &st.CurrentPeriodEnd, &st.CancelAtPeriodEnd, &st.HasCustomer)
	if err != nil {
		return nil, err
	}
	if status != nil {
		st.Status = *status
	}
	if interval != nil {
		st.Interval = *interval
	}
	return &st, nil
}

// liveStatus reports whether a subscription in this state is still running:
// a second one must not be bought next to it.
func liveStatus(status string) bool {
	switch status {
	case "active", "trialing", "past_due", "unpaid", "incomplete", "paused":
		return true
	}
	return false
}

// paidStatus reports whether a subscription in this state gives its plan.
// past_due keeps the plan while Stripe retries the card; when the retries
// run out Stripe ends the subscription and the plan goes with it.
func paidStatus(status string) bool {
	return status == "active" || status == "trialing" || status == "past_due"
}

func (s *SubscriptionService) price(ctx context.Context, plan, interval string) (stripeapi.Price, error) {
	key := PriceLookupKey(plan, interval)
	s.mu.Lock()
	fresh := time.Since(s.pricesAt) < 10*time.Minute
	p, ok := s.prices[key]
	s.mu.Unlock()
	if ok && fresh {
		return p, nil
	}
	var keys []string
	for _, pp := range PaidPlans {
		keys = append(keys, PriceLookupKey(pp.Plan, "month"), PriceLookupKey(pp.Plan, "year"))
	}
	found, err := s.api.PricesByLookupKey(ctx, keys...)
	if err != nil {
		return stripeapi.Price{}, err
	}
	s.mu.Lock()
	s.prices, s.pricesAt = found, time.Now()
	s.mu.Unlock()
	p, ok = found[key]
	if !ok {
		return stripeapi.Price{}, fmt.Errorf("stripe has no active price with lookup key %s (run cmd/stripe-setup)", key)
	}
	return p, nil
}

// Checkout starts the purchase of a plan and returns the payment page.
func (s *SubscriptionService) Checkout(ctx context.Context, userID, plan, interval string) (string, error) {
	if !s.Enabled() {
		return "", ErrBillingOff
	}
	if _, ok := paidPlan(plan); !ok || (interval != "month" && interval != "year") {
		return "", ErrUnknownPlan
	}
	var email, name string
	var customer, status *string
	err := s.db.QueryRow(ctx,
		`SELECT email, name, stripe_customer_id, subscription_status FROM users WHERE id = $1`, userID,
	).Scan(&email, &name, &customer, &status)
	if err != nil {
		return "", err
	}
	if status != nil && liveStatus(*status) {
		return "", ErrAlreadySubscribed
	}
	price, err := s.price(ctx, plan, interval)
	if err != nil {
		return "", err
	}
	if customer == nil {
		id, err := s.api.CreateCustomer(ctx, userID, email, name)
		if err != nil {
			return "", err
		}
		if _, err := s.db.Exec(ctx,
			`UPDATE users SET stripe_customer_id = $1 WHERE id = $2 AND stripe_customer_id IS NULL`, id, userID); err != nil {
			return "", err
		}
		customer = &id
	} else {
		// The stored state can be behind Stripe when a webhook was lost. Ask
		// before selling a second subscription to someone who has one.
		subs, err := s.api.ListSubscriptions(ctx, *customer)
		if err != nil {
			return "", err
		}
		for _, sub := range subs {
			if _, ours := planOf(sub); ours && liveStatus(sub.Status) {
				if err := s.apply(ctx, userID, &sub); err != nil {
					observability.Error(ctx, "billing: sync before checkout", err)
				}
				return "", ErrAlreadySubscribed
			}
		}
	}
	return s.api.CreateCheckoutSession(ctx, stripeapi.CheckoutParams{
		Customer:     *customer,
		UserID:       userID,
		Price:        price.ID,
		SuccessURL:   s.opts.WebURL + "/dashboard/account/?billing=success",
		CancelURL:    s.opts.WebURL + "/pricing/?billing=cancelled",
		AutomaticTax: s.opts.AutomaticTax,
	})
}

// Portal returns the page where a subscriber changes plan or card, reads
// invoices, or cancels.
func (s *SubscriptionService) Portal(ctx context.Context, userID string) (string, error) {
	if !s.Enabled() {
		return "", ErrBillingOff
	}
	var customer *string
	if err := s.db.QueryRow(ctx, `SELECT stripe_customer_id FROM users WHERE id = $1`, userID).Scan(&customer); err != nil {
		return "", err
	}
	if customer == nil {
		return "", ErrNoCustomer
	}
	return s.api.CreatePortalSession(ctx, *customer, s.opts.WebURL+"/dashboard/account/", s.opts.PortalConfiguration)
}

// Refresh sets the account from what Stripe holds for its customer now. The
// page a buyer returns to calls it, so the plan is there even when the
// webhook is late.
func (s *SubscriptionService) Refresh(ctx context.Context, userID string) error {
	if !s.Enabled() {
		return nil
	}
	var customer *string
	if err := s.db.QueryRow(ctx, `SELECT stripe_customer_id FROM users WHERE id = $1`, userID).Scan(&customer); err != nil {
		return err
	}
	if customer == nil {
		return nil
	}
	subs, err := s.api.ListSubscriptions(ctx, *customer)
	if err != nil {
		return err
	}
	// The running one if there is one, otherwise the newest of ours.
	var pick *stripeapi.Subscription
	for i := range subs {
		if _, ours := planOf(subs[i]); !ours {
			continue
		}
		if liveStatus(subs[i].Status) {
			pick = &subs[i]
			break
		}
		if pick == nil || subs[i].Created > pick.Created {
			pick = &subs[i]
		}
	}
	if pick == nil {
		return nil
	}
	return s.apply(ctx, userID, pick)
}

// CancelFor ends the subscription of an account that is being deleted, so
// nobody is charged for an account that no longer exists.
func (s *SubscriptionService) CancelFor(ctx context.Context, userID string) error {
	var customer, sub *string
	if err := s.db.QueryRow(ctx,
		`SELECT stripe_customer_id, stripe_subscription_id FROM users WHERE id = $1`, userID).Scan(&customer, &sub); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}
	if customer == nil {
		return nil
	}
	if !s.Enabled() {
		if sub != nil {
			return errors.New("the account has a subscription but billing is not configured on this server")
		}
		return nil
	}
	subs, err := s.api.ListSubscriptions(ctx, *customer)
	if err != nil {
		return err
	}
	for _, x := range subs {
		if _, ours := planOf(x); ours && liveStatus(x.Status) {
			if err := s.api.CancelSubscription(ctx, x.ID); err != nil {
				return err
			}
		}
	}
	return nil
}

// planOf returns the AddrPass plan a subscription pays for. ok is false for
// a subscription to another product of the same Stripe account.
func planOf(sub stripeapi.Subscription) (plan string, ok bool) {
	for _, item := range sub.Items.Data {
		if p := item.Price.Metadata[PlanMetadataKey]; p != "" {
			if _, known := paidPlan(p); known {
				return p, true
			}
		}
	}
	return "", false
}

func intervalOf(sub stripeapi.Subscription) string {
	for _, item := range sub.Items.Data {
		if item.Price.Metadata[PlanMetadataKey] != "" {
			return item.Price.Interval()
		}
	}
	return ""
}

// HandleWebhook takes one signed event from Stripe. An error means Stripe
// should send it again.
func (s *SubscriptionService) HandleWebhook(ctx context.Context, payload []byte, signature string) error {
	if !s.Enabled() {
		return ErrBillingOff
	}
	ev, err := stripeapi.ParseEvent(payload, signature, s.opts.WebhookSecret, time.Now())
	if err != nil {
		return err
	}
	// A test-mode event must never change an account of a live server, and
	// the other way round.
	if ev.Livemode != s.api.Live() {
		return stripeapi.ErrBadSignature
	}

	var done bool
	err = s.db.QueryRow(ctx,
		`INSERT INTO stripe_events (id, type) VALUES ($1, $2)
		 ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type
		 RETURNING processed_at IS NOT NULL`, ev.ID, ev.Type).Scan(&done)
	if err != nil {
		return err
	}
	if done {
		return nil
	}

	subID, err := subscriptionIn(ev)
	if err != nil {
		return err
	}
	if subID != "" {
		if err := s.syncSubscription(ctx, subID); err != nil {
			return fmt.Errorf("event %s (%s): %w", ev.ID, ev.Type, err)
		}
	}
	_, err = s.db.Exec(ctx, `UPDATE stripe_events SET processed_at = NOW() WHERE id = $1`, ev.ID)
	return err
}

// subscriptionIn finds the subscription an event is about. Empty means the
// event needs nothing done.
func subscriptionIn(ev *stripeapi.Event) (string, error) {
	switch {
	case strings.HasPrefix(ev.Type, "customer.subscription."):
		var o struct {
			ID string `json:"id"`
		}
		err := json.Unmarshal(ev.Data.Object, &o)
		return o.ID, err
	case ev.Type == "checkout.session.completed", ev.Type == "checkout.session.async_payment_succeeded":
		var o struct {
			Subscription string `json:"subscription"`
		}
		err := json.Unmarshal(ev.Data.Object, &o)
		return o.Subscription, err
	case strings.HasPrefix(ev.Type, "invoice."):
		// Older API versions put the subscription on the invoice; newer ones under parent.
		var o struct {
			Subscription string `json:"subscription"`
			Parent       struct {
				SubscriptionDetails struct {
					Subscription string `json:"subscription"`
				} `json:"subscription_details"`
			} `json:"parent"`
		}
		if err := json.Unmarshal(ev.Data.Object, &o); err != nil {
			return "", err
		}
		if o.Subscription != "" {
			return o.Subscription, nil
		}
		return o.Parent.SubscriptionDetails.Subscription, nil
	}
	return "", nil
}

// syncSubscription reads one subscription from Stripe and sets its account from it.
func (s *SubscriptionService) syncSubscription(ctx context.Context, subID string) error {
	sub, err := s.api.GetSubscription(ctx, subID)
	if stripeapi.IsNotFound(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, ours := planOf(*sub); !ours {
		return nil // another product of this Stripe account
	}

	var userID string
	err = s.db.QueryRow(ctx,
		`SELECT id FROM users WHERE id::text = $1 OR stripe_customer_id = $2
		 ORDER BY (stripe_customer_id = $2) DESC NULLS LAST LIMIT 1`,
		sub.Metadata[UserMetadataKey], sub.Customer).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		// The account is gone. Do not keep charging for it.
		if liveStatus(sub.Status) {
			log.Printf("billing: subscription %s has no account; cancelling it", sub.ID)
			return s.api.CancelSubscription(ctx, sub.ID)
		}
		return nil
	}
	if err != nil {
		return err
	}
	return s.apply(ctx, userID, sub)
}

// apply sets an account from a subscription of ours.
func (s *SubscriptionService) apply(ctx context.Context, userID string, sub *stripeapi.Subscription) error {
	plan, _ := planOf(*sub)

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var current *string
	var currentPlan string
	if err := tx.QueryRow(ctx,
		`SELECT stripe_subscription_id, plan FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&current, &currentPlan); err != nil {
		return err
	}
	// News about an older subscription that has ended must not take the plan
	// a newer one pays for.
	if current != nil && *current != sub.ID && !liveStatus(sub.Status) {
		return nil
	}
	// A plan set by hand for a large customer is not Stripe's to change.
	if currentPlan == "enterprise" {
		return nil
	}

	newPlan := "free"
	if paidStatus(sub.Status) {
		newPlan = plan
	}
	limit := PlanLimits[newPlan].ResolutionsPerMonth
	if limit < 0 {
		limit = 999999999
	}
	var subRef, interval *string
	var periodEnd *time.Time
	cancelAtEnd := false
	if liveStatus(sub.Status) {
		subRef = &sub.ID
		if iv := intervalOf(*sub); iv != "" {
			interval = &iv
		}
		if end := sub.PeriodEnd(); !end.IsZero() {
			periodEnd = &end
		}
		cancelAtEnd = sub.CancelAtPeriodEnd
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET plan = $2, plan_resolution_limit = $3, stripe_customer_id = COALESCE(stripe_customer_id, $4),
		        stripe_subscription_id = $5, subscription_status = $6, plan_interval = $7,
		        current_period_end = $8, cancel_at_period_end = $9
		  WHERE id = $1`,
		userID, newPlan, limit, sub.Customer, subRef, sub.Status, interval, periodEnd, cancelAtEnd); err != nil {
		return err
	}
	if newPlan != currentPlan {
		detail, _ := json.Marshal(map[string]string{"from": currentPlan, "to": newPlan, "subscription": sub.ID, "status": sub.Status})
		if _, err := tx.Exec(ctx,
			`INSERT INTO billing_events (user_id, event_type, payload) VALUES ($1, 'plan_changed', $2)`, userID, detail); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
