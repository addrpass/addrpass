// stripe-setup creates or reconciles AddrPass's part of the Stripe account:
// the products and prices of the paid plans, the customer-portal
// configuration and the webhook endpoint.
//
// The Stripe account is shared with other products. Everything made here is
// marked with addrpass metadata and found again by it; nothing else in the
// account is read into a decision or changed.
//
// It is safe to run again: it only creates what is missing. Without -apply
// it prints what it would do. A price whose amount changed gets a new price
// that takes over the lookup key; the old one stays active with its plan
// metadata, so people who subscribed at the old amount keep their plan.
//
//	STRIPE_SECRET_KEY=sk_test_... go run ./cmd/stripe-setup                  # dry run
//	STRIPE_SECRET_KEY=sk_test_... go run ./cmd/stripe-setup -apply -portal
//	STRIPE_SECRET_KEY=rk_live_... go run ./cmd/stripe-setup -live -apply -portal \
//	    -webhook https://api.addrpass.com/api/v1/stripe/webhook -secret-file ./webhook-secret
//
// The webhook signing secret is shown by Stripe once, when the endpoint is
// made. It is written to -secret-file (mode 0600) and never printed.
package main

import (
	"context"
	"flag"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/service"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
)

const (
	taxCode         = "txcd_10103000" // Software as a service, personal use: the code of the account's other products
	productMetadata = "addrpass_product"
	portalMetadata  = "addrpass_portal"
	webhookMetadata = "addrpass_webhook"
)

// The events the API acts on. A new one handled in
// service/subscription.go must be added here and the command run again.
var webhookEvents = []string{
	"checkout.session.completed",
	"checkout.session.async_payment_succeeded",
	"customer.subscription.created",
	"customer.subscription.updated",
	"customer.subscription.deleted",
	"invoice.paid",
	"invoice.payment_failed",
}

type product struct {
	ID       string            `json:"id"`
	Name     string            `json:"name"`
	TaxCode  string            `json:"tax_code"`
	Metadata map[string]string `json:"metadata"`
}

type page[T any] struct {
	Data    []T  `json:"data"`
	HasMore bool `json:"has_more"`
}

type setup struct {
	api   *stripeapi.Client
	apply bool
}

func (s *setup) say(verb, what string) {
	prefix := ""
	if !s.apply {
		prefix = "[dry run] "
	}
	fmt.Printf("%s%-9s %s\n", prefix, verb, what)
}

func main() {
	apply := flag.Bool("apply", false, "make the changes (default: only print them)")
	live := flag.Bool("live", false, "allow a live key")
	portal := flag.Bool("portal", false, "also create or update the customer-portal configuration")
	webhook := flag.String("webhook", "", "also create or update the webhook endpoint at this address")
	secretFile := flag.String("secret-file", "", "where to write a new webhook endpoint's signing secret")
	webURL := flag.String("web", "https://addrpass.com", "the website, for the portal's return link and policy links")
	flag.Parse()

	if err := run(*apply, *live, *portal, *webhook, *secretFile, strings.TrimRight(*webURL, "/")); err != nil {
		fmt.Fprintln(os.Stderr, "stripe-setup:", err)
		os.Exit(1)
	}
}

func run(apply, live, portal bool, webhook, secretFile, webURL string) error {
	key := strings.TrimSpace(os.Getenv("STRIPE_SECRET_KEY"))
	switch {
	case key == "":
		return fmt.Errorf("STRIPE_SECRET_KEY is not set")
	case !stripeapi.IsLiveKey(key) && !stripeapi.IsTestKey(key):
		return fmt.Errorf("STRIPE_SECRET_KEY is not a Stripe secret or restricted key")
	case stripeapi.IsLiveKey(key) && !live:
		return fmt.Errorf("refusing to touch a live Stripe account without -live")
	case webhook != "" && apply && secretFile == "":
		return fmt.Errorf("-webhook needs -secret-file: the signing secret is shown once and must be kept")
	}
	s := &setup{api: stripeapi.New(key, os.Getenv("STRIPE_API_BASE")), apply: apply}
	mode := "test"
	if s.api.Live() {
		mode = "LIVE"
	}
	fmt.Printf("stripe-setup: %s mode, %s\n", mode, map[bool]string{true: "applying", false: "dry run"}[apply])

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	products, err := s.products(ctx)
	if err != nil {
		return err
	}
	prices, err := s.prices(ctx, products)
	if err != nil {
		return err
	}
	if portal {
		if err := s.portal(ctx, products, prices, webURL); err != nil {
			return err
		}
	}
	if webhook != "" {
		if err := s.webhook(ctx, webhook, secretFile); err != nil {
			return err
		}
	}
	if !apply {
		fmt.Println("Nothing was changed. Run again with -apply.")
	}
	return nil
}

// products finds or creates one product per paid plan and returns their ids by plan.
func (s *setup) products(ctx context.Context) (map[string]string, error) {
	have := map[string]product{}
	after := ""
	for {
		q := url.Values{"limit": {"100"}, "active": {"true"}}
		if after != "" {
			q.Set("starting_after", after)
		}
		var out page[product]
		if err := s.api.Do(ctx, http.MethodGet, "/v1/products", q, "", &out); err != nil {
			return nil, err
		}
		for _, p := range out.Data {
			if k := p.Metadata[productMetadata]; k != "" {
				if _, dup := have[k]; !dup {
					have[k] = p
				}
			}
			after = p.ID
		}
		if !out.HasMore || len(out.Data) == 0 {
			break
		}
	}

	ids := map[string]string{}
	for _, plan := range service.PaidPlans {
		form := url.Values{"name": {plan.Name}, "description": {plan.Description}, "tax_code": {taxCode}, "metadata[" + productMetadata + "]": {plan.Plan}}
		if p, ok := have[plan.Plan]; ok {
			ids[plan.Plan] = p.ID
			if p.Name == plan.Name && p.TaxCode == taxCode {
				s.say("ok", "product "+plan.Name)
				continue
			}
			s.say("update", "product "+plan.Name)
			if s.apply {
				if err := s.api.Do(ctx, http.MethodPost, "/v1/products/"+p.ID, form, "", nil); err != nil {
					return nil, err
				}
			}
			continue
		}
		s.say("create", "product "+plan.Name)
		if s.apply {
			var made product
			if err := s.api.Do(ctx, http.MethodPost, "/v1/products", form, "", &made); err != nil {
				return nil, err
			}
			ids[plan.Plan] = made.ID
		}
	}
	return ids, nil
}

// prices finds or creates the monthly and yearly price of each plan and
// returns their ids by lookup key.
func (s *setup) prices(ctx context.Context, products map[string]string) (map[string]string, error) {
	ids := map[string]string{}
	for _, plan := range service.PaidPlans {
		for _, spec := range []struct {
			interval string
			cents    int64
		}{{"month", plan.MonthlyCents}, {"year", plan.YearlyCents}} {
			key := service.PriceLookupKey(plan.Plan, spec.interval)
			label := fmt.Sprintf("price %s ($%d.%02d a %s)", key, spec.cents/100, spec.cents%100, spec.interval)

			found, err := s.api.PricesByLookupKey(ctx, key)
			if err != nil {
				return nil, err
			}
			existing, ok := found[key]
			if ok && existing.UnitAmount == spec.cents && existing.Currency == "usd" && existing.Interval() == spec.interval {
				ids[key] = existing.ID
				if existing.Metadata[service.PlanMetadataKey] == plan.Plan {
					s.say("ok", label)
					continue
				}
				s.say("metadata", label)
				if s.apply {
					form := url.Values{"metadata[" + service.PlanMetadataKey + "]": {plan.Plan}}
					if err := s.api.Do(ctx, http.MethodPost, "/v1/prices/"+existing.ID, form, "", nil); err != nil {
						return nil, err
					}
				}
				continue
			}
			if ok {
				s.say("replace", fmt.Sprintf("%s: %s stays for the people subscribed at $%d.%02d", key, existing.ID, existing.UnitAmount/100, existing.UnitAmount%100))
			}
			s.say("create", label)
			if !s.apply {
				continue
			}
			productID := products[plan.Plan]
			if productID == "" {
				return nil, fmt.Errorf("no product for plan %s", plan.Plan)
			}
			name := strings.TrimPrefix(plan.Name, "AddrPass ") + " " + spec.interval + "ly"
			form := url.Values{
				"product":             {productID},
				"currency":            {"usd"},
				"unit_amount":         {fmt.Sprint(spec.cents)},
				"recurring[interval]": {spec.interval},
				"lookup_key":          {key},
				"transfer_lookup_key": {"true"},
				"nickname":            {name},
				"metadata[" + service.PlanMetadataKey + "]": {plan.Plan},
			}
			var made stripeapi.Price
			if err := s.api.Do(ctx, http.MethodPost, "/v1/prices", form, "", &made); err != nil {
				return nil, err
			}
			ids[key] = made.ID
		}
	}
	return ids, nil
}

// portal creates or updates the page where a subscriber manages the plan.
// It offers AddrPass's plans only, and cancelling keeps the plan until the
// end of the paid period.
func (s *setup) portal(ctx context.Context, products, prices map[string]string, webURL string) error {
	var existing page[struct {
		ID       string            `json:"id"`
		Metadata map[string]string `json:"metadata"`
	}]
	if err := s.api.Do(ctx, http.MethodGet, "/v1/billing_portal/configurations", url.Values{"limit": {"100"}, "active": {"true"}}, "", &existing); err != nil {
		return err
	}
	id := ""
	for _, c := range existing.Data {
		if c.Metadata[portalMetadata] == "true" {
			id = c.ID
			break
		}
	}

	form := url.Values{
		"business_profile[headline]":                               {"AddrPass: manage your plan"},
		"business_profile[privacy_policy_url]":                     {webURL + "/privacy/"},
		"business_profile[terms_of_service_url]":                   {webURL + "/privacy/"},
		"default_return_url":                                       {webURL + "/dashboard/account/"},
		"features[invoice_history][enabled]":                       {"true"},
		"features[payment_method_update][enabled]":                 {"true"},
		"features[customer_update][enabled]":                       {"true"},
		"features[customer_update][allowed_updates][]":             {"email", "name", "address", "tax_id"},
		"features[subscription_cancel][enabled]":                   {"true"},
		"features[subscription_cancel][mode]":                      {"at_period_end"},
		"features[subscription_update][enabled]":                   {"true"},
		"features[subscription_update][default_allowed_updates][]": {"price"},
		"features[subscription_update][proration_behavior]":        {"create_prorations"},
		"metadata[" + portalMetadata + "]":                         {"true"},
	}
	for i, plan := range service.PaidPlans {
		prefix := fmt.Sprintf("features[subscription_update][products][%d]", i)
		form.Set(prefix+"[product]", products[plan.Plan])
		for _, interval := range []string{"month", "year"} {
			form.Add(prefix+"[prices][]", prices[service.PriceLookupKey(plan.Plan, interval)])
		}
	}

	path, verb := "/v1/billing_portal/configurations", "create"
	if id != "" {
		path, verb = path+"/"+id, "update"
	}
	s.say(verb, "customer-portal configuration "+id)
	if !s.apply {
		return nil
	}
	var made struct {
		ID string `json:"id"`
	}
	if err := s.api.Do(ctx, http.MethodPost, path, form, "", &made); err != nil {
		return err
	}
	fmt.Printf("\nSet on the server (not a secret):\n  STRIPE_PORTAL_CONFIGURATION=%s\n\n", made.ID)
	return nil
}

// webhook creates the endpoint Stripe sends events to, or brings the event
// list of the existing one up to date.
func (s *setup) webhook(ctx context.Context, address, secretFile string) error {
	var existing page[struct {
		ID            string   `json:"id"`
		URL           string   `json:"url"`
		Status        string   `json:"status"`
		EnabledEvents []string `json:"enabled_events"`
	}]
	if err := s.api.Do(ctx, http.MethodGet, "/v1/webhook_endpoints", url.Values{"limit": {"100"}}, "", &existing); err != nil {
		return err
	}
	form := url.Values{"description": {"AddrPass subscriptions"}, "metadata[" + webhookMetadata + "]": {"true"}}
	for _, e := range webhookEvents {
		form.Add("enabled_events[]", e)
	}
	for _, w := range existing.Data {
		if w.URL != address {
			continue
		}
		if strings.Join(w.EnabledEvents, ",") == strings.Join(webhookEvents, ",") && w.Status == "enabled" {
			s.say("ok", "webhook endpoint "+address)
			return nil
		}
		s.say("update", "webhook endpoint "+address+" (events; its signing secret stays the same)")
		if s.apply {
			form.Set("disabled", "false")
			return s.api.Do(ctx, http.MethodPost, "/v1/webhook_endpoints/"+w.ID, form, "", nil)
		}
		return nil
	}

	s.say("create", "webhook endpoint "+address)
	if !s.apply {
		return nil
	}
	// Refuse before creating: an endpoint whose secret was lost has to be made again.
	file, err := os.OpenFile(secretFile, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return fmt.Errorf("secret file: %w", err)
	}
	defer file.Close()
	form.Set("url", address)
	form.Set("api_version", stripeapi.APIVersion)
	var made struct {
		ID     string `json:"id"`
		Secret string `json:"secret"`
	}
	if err := s.api.Do(ctx, http.MethodPost, "/v1/webhook_endpoints", form, "", &made); err != nil {
		os.Remove(secretFile)
		return err
	}
	if _, err := file.WriteString(made.Secret + "\n"); err != nil {
		return fmt.Errorf("endpoint %s was created but its secret could not be written: %w", made.ID, err)
	}
	fmt.Printf("\nThe signing secret of %s is in %s. Put it on the server as STRIPE_WEBHOOK_SECRET, then delete the file.\n\n", made.ID, secretFile)
	return nil
}
