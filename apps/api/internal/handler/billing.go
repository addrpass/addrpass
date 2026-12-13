package handler

import (
	"errors"
	"io"
	"net/http"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/service"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
)

type BillingHandler struct {
	billing *service.BillingService
	subs    *service.SubscriptionService
}

func NewBillingHandler(billing *service.BillingService, subs *service.SubscriptionService) *BillingHandler {
	return &BillingHandler{billing: billing, subs: subs}
}

// Checkout starts the purchase of a paid plan and answers with the address
// of Stripe's payment page.
func (h *BillingHandler) Checkout(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Plan     string `json:"plan"`
		Interval string `json:"interval"`
	}
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Interval == "" {
		req.Interval = "month"
	}
	url, err := h.subs.Checkout(r.Context(), middleware.GetUserID(r.Context()), req.Plan, req.Interval)
	h.answerURL(w, r, url, err, "checkout")
}

// Portal answers with the address of the page where a subscriber changes
// plan or card, reads invoices, or cancels.
func (h *BillingHandler) Portal(w http.ResponseWriter, r *http.Request) {
	url, err := h.subs.Portal(r.Context(), middleware.GetUserID(r.Context()))
	h.answerURL(w, r, url, err, "portal")
}

func (h *BillingHandler) answerURL(w http.ResponseWriter, r *http.Request, url string, err error, what string) {
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, map[string]string{"url": url})
	case errors.Is(err, service.ErrBillingOff):
		writeError(w, http.StatusServiceUnavailable, "paid plans cannot be bought here yet")
	case errors.Is(err, service.ErrUnknownPlan):
		writeError(w, http.StatusBadRequest, "plan must be pro or business, interval month or year")
	case errors.Is(err, service.ErrAlreadySubscribed):
		writeError(w, http.StatusConflict, "you already have a subscription; change it under Manage billing")
	case errors.Is(err, service.ErrNoCustomer):
		writeError(w, http.StatusConflict, "there is no subscription to manage yet")
	default:
		observability.Error(r.Context(), "billing "+what, err)
		writeError(w, http.StatusBadGateway, "the payment service did not answer; try again in a moment")
	}
}

// Refresh sets the account from its subscription at Stripe and answers with
// the usage, so the page a buyer returns to shows the plan they paid for.
func (h *BillingHandler) Refresh(w http.ResponseWriter, r *http.Request) {
	if err := h.subs.Refresh(r.Context(), middleware.GetUserID(r.Context())); err != nil {
		observability.Error(r.Context(), "billing refresh", err)
	}
	h.GetUsage(w, r)
}

// StripeWebhook receives Stripe's signed events. Anything but 2xx makes
// Stripe send the event again, for up to three days.
func (h *BillingHandler) StripeWebhook(w http.ResponseWriter, r *http.Request) {
	payload, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "unreadable body")
		return
	}
	err = h.subs.HandleWebhook(r.Context(), payload, r.Header.Get(stripeapi.SignatureHeader))
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, map[string]bool{"received": true})
	case errors.Is(err, service.ErrBillingOff):
		writeError(w, http.StatusServiceUnavailable, "billing is not configured")
	case errors.Is(err, stripeapi.ErrBadSignature):
		writeError(w, http.StatusBadRequest, "signature does not match")
	default:
		observability.Error(r.Context(), "stripe webhook", err)
		writeError(w, http.StatusInternalServerError, "not processed")
	}
}

// GetUsage returns the current user's usage and plan info.
func (h *BillingHandler) GetUsage(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())

	plan, _ := h.billing.GetUserPlan(r.Context(), userID)
	usage, _ := h.billing.GetMonthlyUsage(r.Context(), userID)
	history, _ := h.billing.GetUsageHistory(r.Context(), userID, 6)

	allowance, err := h.billing.GetAllowance(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load usage")
		return
	}

	sub, err := h.subs.State(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load usage")
		return
	}

	config := service.PlanLimits[plan]
	limit := config.ResolutionsPerMonth
	if limit < 0 {
		limit = -1 // unlimited
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"plan":                  plan,
		"resolutions_used":      usage,
		"resolutions_limit":     limit,
		"hard_limit":            config.HardLimit,
		"addresses_used":        allowance.AddressesUsed,
		"addresses_limit":       allowance.AddressesLimit,
		"shares_used":           allowance.SharesUsed,
		"shares_limit":          allowance.SharesLimit,
		"requests_open":         allowance.RequestsOpen,
		"requests_limit":        allowance.RequestsLimit,
		"request_answers_limit": allowance.RequestAnswersLimit,
		"history":               history,
		"month":                 service.CurrentMonth(),
		"billing_available":     h.subs.Enabled(),
		"subscription":          sub,
	})
}

// GetPlanLimits returns the limits for all plans (public).
func (h *BillingHandler) GetPlanLimits(w http.ResponseWriter, r *http.Request) {
	plans := map[string]interface{}{
		"free": map[string]interface{}{
			"price":           0,
			"addresses":       3,
			"shares":          10,
			"resolutions":     250,
			"hard_limit":      true,
			"open_requests":   3,
			"request_answers": 100,
			"features":        []string{"QR codes", "PIN protection", "Expiration", "Access logs"},
		},
		"pro": map[string]interface{}{
			"price":        9,
			"price_yearly": 90,
			"addresses":    -1,
			"shares":       -1,
			"resolutions":  1000,
			"hard_limit":   false,
			"features":     []string{"Everything in Free", "Webhooks", "API access", "Priority support"},
		},
		"business": map[string]interface{}{
			"price":        49,
			"price_yearly": 490,
			"addresses":    -1,
			"shares":       -1,
			"resolutions":  10000,
			"hard_limit":   false,
			"features":     []string{"Everything in Pro", "API keys", "OAuth2", "Delegations", "Shipping labels", "Team management"},
		},
		"enterprise": map[string]interface{}{
			"price":       -1,
			"addresses":   -1,
			"shares":      -1,
			"resolutions": -1,
			"hard_limit":  false,
			"features":    []string{"Everything in Business", "Unlimited resolutions", "SLA", "Dedicated support", "Data residency"},
		},
	}

	writeJSON(w, http.StatusOK, plans)
}
