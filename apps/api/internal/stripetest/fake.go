// Package stripetest is a stand-in for Stripe, for the handler tests and the
// end-to-end server. It keeps customers, checkout sessions and subscriptions
// in memory, answers the calls internal/stripeapi makes, and sends signed
// webhook events the way Stripe does. It never talks to Stripe.
package stripetest

import (
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/service"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
)

const (
	// Key is the secret key the stand-in accepts.
	Key = "sk_test_addrpass_standin"
	// WebhookSecret signs the events it sends.
	WebhookSecret = "whsec_addrpass_standin"
)

type session struct {
	ID, Customer, Price, SuccessURL, CancelURL, UserID string
	Subscription                                       string
}

type subscription struct {
	ID, Customer, Price, Status, UserID string
	CancelAtPeriodEnd                   bool
	PeriodEnd, Created                  int64
}

// Fake is one stand-in Stripe account.
type Fake struct {
	// PublicURL is where a browser reaches the stand-in's payment and portal pages.
	PublicURL string
	// Deliver hands a signed event to the API's webhook route.
	Deliver func(payload []byte, signature string)

	mu        sync.Mutex
	seq       int
	prices    map[string]stripeapi.Price // by id
	customers map[string]string          // idempotency key -> id
	sessions  map[string]*session
	subs      map[string]*subscription
	// Down makes every API call fail, as when Stripe cannot be reached.
	Down bool
}

// New returns a stand-in that sells the AddrPass catalogue, plus one price
// of another product of the same account.
func New() *Fake {
	f := &Fake{prices: map[string]stripeapi.Price{}, customers: map[string]string{}, sessions: map[string]*session{}, subs: map[string]*subscription{}}
	add := func(key, plan, interval string, cents int64) {
		p := stripeapi.Price{ID: "price_" + key, Active: true, Currency: "usd", UnitAmount: cents, LookupKey: key, Metadata: map[string]string{}}
		if plan != "" {
			p.Metadata[service.PlanMetadataKey] = plan
		}
		p.Recurring = &struct {
			Interval string `json:"interval"`
		}{Interval: interval}
		f.prices[p.ID] = p
	}
	for _, pp := range service.PaidPlans {
		add(service.PriceLookupKey(pp.Plan, "month"), pp.Plan, "month", pp.MonthlyCents)
		add(service.PriceLookupKey(pp.Plan, "year"), pp.Plan, "year", pp.YearlyCents)
	}
	add("otherproduct_pro_monthly", "", "month", 1900)
	return f
}

func (f *Fake) next(prefix string) string {
	f.seq++
	return fmt.Sprintf("%s_%04d", prefix, f.seq)
}

func (f *Fake) subJSON(s *subscription) map[string]any {
	return map[string]any{
		"id": s.ID, "object": "subscription", "customer": s.Customer, "status": s.Status,
		"cancel_at_period_end": s.CancelAtPeriodEnd, "current_period_end": s.PeriodEnd, "created": s.Created,
		"metadata": map[string]string{service.UserMetadataKey: s.UserID},
		"items":    map[string]any{"data": []any{map[string]any{"price": f.prices[s.Price]}}},
	}
}

// send signs and delivers one event. Called without the lock held.
func (f *Fake) send(id, typ string, object any) {
	if f.Deliver == nil {
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"id": id, "object": "event", "type": typ, "livemode": false,
		"data": map[string]any{"object": object},
	})
	f.Deliver(payload, stripeapi.Sign(payload, WebhookSecret, time.Now()))
}

// Pay completes a checkout session as a buyer with a good card does, and
// returns the new subscription's id.
func (f *Fake) Pay(sessionID string) (string, error) {
	f.mu.Lock()
	s, ok := f.sessions[sessionID]
	if !ok {
		f.mu.Unlock()
		return "", fmt.Errorf("no such session %s", sessionID)
	}
	if s.Subscription != "" {
		id := s.Subscription
		f.mu.Unlock()
		return id, nil
	}
	now := time.Now()
	end := now.AddDate(0, 1, 0)
	if f.prices[s.Price].Interval() == "year" {
		end = now.AddDate(1, 0, 0)
	}
	sub := &subscription{ID: f.next("sub"), Customer: s.Customer, Price: s.Price, Status: "active", UserID: s.UserID, PeriodEnd: end.Unix(), Created: now.Unix()}
	f.subs[sub.ID] = sub
	s.Subscription = sub.ID
	subObj := f.subJSON(sub)
	sessObj := map[string]any{"id": s.ID, "object": "checkout.session", "mode": "subscription", "customer": s.Customer, "subscription": sub.ID, "client_reference_id": s.UserID}
	evSub, evSess := f.next("evt"), f.next("evt")
	f.mu.Unlock()

	f.send(evSub, "customer.subscription.created", subObj)
	f.send(evSess, "checkout.session.completed", sessObj)
	return sub.ID, nil
}

// Change alters a subscription as Stripe or the customer portal would, and
// sends the event. status may be empty to keep it. It returns the event sent.
func (f *Fake) Change(subID, status string, cancelAtPeriodEnd *bool, price string) (payload []byte, signature string, err error) {
	f.mu.Lock()
	s, ok := f.subs[subID]
	if !ok {
		f.mu.Unlock()
		return nil, "", fmt.Errorf("no such subscription %s", subID)
	}
	if status != "" {
		s.Status = status
	}
	if cancelAtPeriodEnd != nil {
		s.CancelAtPeriodEnd = *cancelAtPeriodEnd
	}
	if price != "" {
		s.Price = price
	}
	typ := "customer.subscription.updated"
	if s.Status == "canceled" {
		typ = "customer.subscription.deleted"
	}
	obj := f.subJSON(s)
	id := f.next("evt")
	f.mu.Unlock()

	payload, _ = json.Marshal(map[string]any{"id": id, "object": "event", "type": typ, "livemode": false, "data": map[string]any{"object": obj}})
	signature = stripeapi.Sign(payload, WebhookSecret, time.Now())
	if f.Deliver != nil {
		f.Deliver(payload, signature)
	}
	return payload, signature, nil
}

// Status reports a subscription's state, or "" when there is none.
func (f *Fake) Status(subID string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if s, ok := f.subs[subID]; ok {
		return s.Status
	}
	return ""
}

// SubscriptionsOf lists a customer's subscription ids.
func (f *Fake) SubscriptionsOf(customer string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var ids []string
	for id, s := range f.subs {
		if s.Customer == customer {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

// AddForeign gives a customer a running subscription to another product of
// the same Stripe account and returns its id.
func (f *Fake) AddForeign(customer string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	now := time.Now()
	sub := &subscription{ID: f.next("sub"), Customer: customer, Price: "price_otherproduct_pro_monthly", Status: "active", PeriodEnd: now.AddDate(0, 1, 0).Unix(), Created: now.Unix()}
	f.subs[sub.ID] = sub
	return sub.ID
}

// LastSession returns the newest checkout session id of a customer.
func (f *Fake) LastSession() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	last := ""
	for id := range f.sessions {
		if id > last {
			last = id
		}
	}
	return last
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func refuse(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"error": map[string]string{"type": "invalid_request_error", "message": msg}})
}

// ServeHTTP answers both the API calls (under /v1/) and the pages a browser
// is sent to (/pay/ and /portal/). Mount it with http.StripPrefix when it
// does not sit at the root.
func (f *Fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case strings.HasPrefix(r.URL.Path, "/pay/"):
		f.payPage(w, r)
		return
	case strings.HasPrefix(r.URL.Path, "/portal/"):
		f.portalPage(w, r)
		return
	}
	if r.Header.Get("Authorization") != "Bearer "+Key {
		refuse(w, http.StatusUnauthorized, "Invalid API Key provided")
		return
	}
	if r.Header.Get("Stripe-Version") != stripeapi.APIVersion {
		refuse(w, http.StatusBadRequest, "unexpected Stripe-Version")
		return
	}
	f.mu.Lock()
	down := f.Down
	f.mu.Unlock()
	if down {
		refuse(w, http.StatusServiceUnavailable, "Stripe is unavailable")
		return
	}
	_ = r.ParseForm()
	path := r.URL.Path

	switch {
	case r.Method == http.MethodPost && path == "/v1/customers":
		key := r.Header.Get("Idempotency-Key")
		f.mu.Lock()
		id, ok := f.customers[key]
		if !ok || key == "" {
			id = f.next("cus")
			f.customers[key] = id
		}
		f.mu.Unlock()
		writeJSON(w, 200, map[string]string{"id": id, "object": "customer"})

	case r.Method == http.MethodPost && path == "/v1/checkout/sessions":
		price := r.Form.Get("line_items[0][price]")
		f.mu.Lock()
		if _, ok := f.prices[price]; !ok || r.Form.Get("mode") != "subscription" || r.Form.Get("customer") == "" {
			f.mu.Unlock()
			refuse(w, 400, "bad checkout session")
			return
		}
		s := &session{ID: f.next("cs_test"), Customer: r.Form.Get("customer"), Price: price, SuccessURL: r.Form.Get("success_url"),
			CancelURL: r.Form.Get("cancel_url"), UserID: r.Form.Get("subscription_data[metadata][" + service.UserMetadataKey + "]")}
		f.sessions[s.ID] = s
		f.mu.Unlock()
		writeJSON(w, 200, map[string]string{"id": s.ID, "object": "checkout.session", "url": f.PublicURL + "/pay/" + s.ID})

	case r.Method == http.MethodPost && path == "/v1/billing_portal/sessions":
		q := url.Values{"return": {r.Form.Get("return_url")}}
		writeJSON(w, 200, map[string]string{"object": "billing_portal.session", "url": f.PublicURL + "/portal/" + r.Form.Get("customer") + "?" + q.Encode()})

	case r.Method == http.MethodGet && path == "/v1/prices":
		want := r.URL.Query()["lookup_keys[]"]
		var out []stripeapi.Price
		f.mu.Lock()
		for _, p := range f.prices {
			for _, k := range want {
				if p.LookupKey == k {
					out = append(out, p)
				}
			}
		}
		f.mu.Unlock()
		writeJSON(w, 200, map[string]any{"object": "list", "data": out, "has_more": false})

	case r.Method == http.MethodGet && path == "/v1/subscriptions":
		customer := r.URL.Query().Get("customer")
		var out []any
		f.mu.Lock()
		var subs []*subscription
		for _, s := range f.subs {
			if s.Customer == customer {
				subs = append(subs, s)
			}
		}
		sort.Slice(subs, func(i, j int) bool { return subs[i].ID > subs[j].ID })
		for _, s := range subs {
			out = append(out, f.subJSON(s))
		}
		f.mu.Unlock()
		if out == nil {
			out = []any{}
		}
		writeJSON(w, 200, map[string]any{"object": "list", "data": out, "has_more": false})

	case strings.HasPrefix(path, "/v1/subscriptions/"):
		id := strings.TrimPrefix(path, "/v1/subscriptions/")
		f.mu.Lock()
		s, ok := f.subs[id]
		if !ok {
			f.mu.Unlock()
			refuse(w, 404, "No such subscription: "+id)
			return
		}
		if r.Method == http.MethodDelete {
			s.Status = "canceled"
		}
		obj := f.subJSON(s)
		f.mu.Unlock()
		writeJSON(w, 200, obj)

	default:
		refuse(w, 404, "the stand-in has no "+r.Method+" "+path)
	}
}

// payPage is Stripe's hosted payment page, reduced to two choices.
func (f *Fake) payPage(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/pay/")
	f.mu.Lock()
	s, ok := f.sessions[id]
	var price stripeapi.Price
	if ok {
		price = f.prices[s.Price]
	}
	f.mu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	switch r.URL.Query().Get("do") {
	case "pay":
		if _, err := f.Pay(id); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		http.Redirect(w, r, s.SuccessURL, http.StatusSeeOther)
	case "back":
		http.Redirect(w, r, s.CancelURL, http.StatusSeeOther)
	case "status":
		// For tests: the state of the subscription this session made.
		f.mu.Lock()
		state := ""
		if sub, ok := f.subs[s.Subscription]; ok {
			state = sub.Status
		}
		f.mu.Unlock()
		fmt.Fprint(w, state)
	default:
		page(w, "Pay", fmt.Sprintf(`<p>%s, $%d.%02d per %s</p><p><a href="?do=pay">Pay</a> · <a href="?do=back">Back</a></p>`,
			html.EscapeString(price.LookupKey), price.UnitAmount/100, price.UnitAmount%100, price.Interval()))
	}
}

// portalPage is the customer portal, reduced to cancelling and resuming.
func (f *Fake) portalPage(w http.ResponseWriter, r *http.Request) {
	customer := strings.TrimPrefix(r.URL.Path, "/portal/")
	back := r.URL.Query().Get("return")
	do := r.URL.Query().Get("do")
	if do == "" {
		q := url.Values{"return": {back}}
		page(w, "Billing", fmt.Sprintf(`<p><a href="?do=cancel&%[1]s">Cancel at the end of the period</a> · <a href="?do=resume&%[1]s">Keep the plan</a> · <a href="?do=end&%[1]s">End now</a> · <a href="%[2]s">Return</a></p>`,
			html.EscapeString(q.Encode()), html.EscapeString(back)))
		return
	}
	for _, id := range f.SubscriptionsOf(customer) {
		if st := f.Status(id); st == "canceled" {
			continue
		}
		switch do {
		case "cancel":
			yes := true
			_, _, _ = f.Change(id, "", &yes, "")
		case "resume":
			no := false
			_, _, _ = f.Change(id, "", &no, "")
		case "end":
			_, _, _ = f.Change(id, "canceled", nil, "")
		}
	}
	http.Redirect(w, r, back, http.StatusSeeOther)
}

func page(w http.ResponseWriter, title, body string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	fmt.Fprintf(w, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>%[1]s (stand-in Stripe)</title></head><body><main><h1>%[1]s</h1>%[2]s</main></body></html>`, title, body)
}
