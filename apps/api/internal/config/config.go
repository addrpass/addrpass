package config

import (
	"errors"
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/addrpass/addrpass/apps/api/internal/mailer"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
	"github.com/addrpass/addrpass/apps/api/internal/vault"
)

const (
	EnvDevelopment = "development"

	// Fixed values that are only ever used when APP_ENV=development.
	devJWTSecret  = "dev-secret-change-in-production"
	devAddressKEK = "ZGV2LW9ubHktYWRkcnBhc3Mta2VrLTMyLWJ5dGVzISE=" // "dev-only-addrpass-kek-32-bytes!!"

	defaultWebOrigin = "https://addrpass.com"
	devWebOrigin     = "http://localhost:3000"
	defaultEmailFrom = "AddrPass <no-reply@addrpass.com>"
)

// Placeholder secrets that must never be accepted outside development.
var placeholderSecrets = map[string]bool{
	devJWTSecret:              true,
	"change-me-in-production": true,
}

type Config struct {
	Port        string
	DatabaseURL string
	JWTSecret   string
	BaseURL     string
	AppEnv      string
	// SentryDSN turns error reporting on. Empty: failures are only logged.
	SentryDSN   string
	AddressKEK  []byte
	CORSOrigins []string
	// Mailer sends verification and reset codes. Nil in development without
	// email settings: codes are then written to the server log.
	Mailer mailer.Mailer
	// WebURL is the website: where a buyer returns to after paying.
	WebURL string
	// Stripe sells the paid plans. Without a key nothing can be bought.
	Stripe StripeConfig
}

// StripeConfig is the link to Stripe.
type StripeConfig struct {
	SecretKey string
	// WebhookSecret signs the events Stripe sends to /api/v1/stripe/webhook.
	WebhookSecret string
	// PortalConfiguration is the customer-portal setup made by cmd/stripe-setup.
	// The Stripe account is shared: its default portal offers other products.
	PortalConfiguration string
	// AutomaticTax lets Stripe Tax work out VAT at checkout.
	AutomaticTax bool
	// APIBase replaces Stripe's address in tests.
	APIBase string
}

func (c *Config) IsDevelopment() bool { return c.AppEnv == EnvDevelopment }

// Load reads configuration from the environment. Outside development it
// refuses to proceed without JWT_SECRET and ADDRESS_KEK.
func Load() (*Config, error) {
	cfg := &Config{
		Port:        getEnv("PORT", "8080"),
		DatabaseURL: getEnv("DATABASE_URL", "postgres://addrpass:addrpass@localhost:5432/addrpass?sslmode=disable"),
		BaseURL:     strings.TrimRight(getEnv("BASE_URL", "http://localhost:8080"), "/"),
		AppEnv:      strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV"))),
		SentryDSN:   strings.TrimSpace(os.Getenv("SENTRY_DSN")),
		JWTSecret:   os.Getenv("JWT_SECRET"),
	}
	dev := cfg.IsDevelopment()

	if cfg.JWTSecret == "" {
		if !dev {
			return nil, errors.New("JWT_SECRET is required (set APP_ENV=development to use a fixed development secret)")
		}
		log.Println("WARNING: JWT_SECRET not set, using the fixed development secret. Never run like this in production.")
		cfg.JWTSecret = devJWTSecret
	} else if !dev && placeholderSecrets[cfg.JWTSecret] {
		return nil, errors.New("JWT_SECRET is set to a placeholder value; generate a real secret")
	}

	kek := os.Getenv("ADDRESS_KEK")
	if kek == "" {
		if !dev {
			return nil, errors.New("ADDRESS_KEK is required: base64 of 32 random bytes (set APP_ENV=development to use a fixed development key)")
		}
		log.Println("WARNING: ADDRESS_KEK not set, using the fixed development key. Never run like this in production.")
		kek = devAddressKEK
	} else if !dev && kek == devAddressKEK {
		return nil, errors.New("ADDRESS_KEK is set to the development key; generate a real key")
	}
	key, err := vault.ParseKEK(kek)
	if err != nil {
		return nil, fmt.Errorf("ADDRESS_KEK: %w", err)
	}
	cfg.AddressKEK = key

	cfg.WebURL = strings.TrimRight(getEnv("WEB_URL", defaultWebOrigin), "/")
	if dev && os.Getenv("WEB_URL") == "" {
		cfg.WebURL = devWebOrigin
	}

	cfg.Stripe = StripeConfig{
		SecretKey:           strings.TrimSpace(os.Getenv("STRIPE_SECRET_KEY")),
		WebhookSecret:       strings.TrimSpace(os.Getenv("STRIPE_WEBHOOK_SECRET")),
		PortalConfiguration: strings.TrimSpace(os.Getenv("STRIPE_PORTAL_CONFIGURATION")),
		AutomaticTax:        getEnv("STRIPE_AUTOMATIC_TAX", "true") != "false",
	}
	if key := cfg.Stripe.SecretKey; key != "" {
		switch {
		case cfg.Stripe.WebhookSecret == "":
			return nil, errors.New("STRIPE_WEBHOOK_SECRET is required with STRIPE_SECRET_KEY: without it a payment never reaches the account")
		case !stripeapi.IsLiveKey(key) && !stripeapi.IsTestKey(key):
			return nil, errors.New("STRIPE_SECRET_KEY is not a Stripe secret or restricted key")
		case !dev && stripeapi.IsTestKey(key) && os.Getenv("STRIPE_ALLOW_TEST_MODE") != "true":
			// With a test key anyone gets a paid plan with Stripe's test card.
			return nil, errors.New("STRIPE_SECRET_KEY is a test key; a production server needs a live key (set STRIPE_ALLOW_TEST_MODE=true for a staging server)")
		case !dev && cfg.Stripe.PortalConfiguration == "":
			return nil, errors.New("STRIPE_PORTAL_CONFIGURATION is required with STRIPE_SECRET_KEY: the Stripe account's default portal belongs to other products (cmd/stripe-setup prints the id)")
		}
	} else if !dev {
		log.Println("STRIPE_SECRET_KEY not set: paid plans cannot be bought on this server.")
	}

	cfg.CORSOrigins = parseOrigins(os.Getenv("CORS_ORIGINS"))
	if len(cfg.CORSOrigins) == 0 {
		cfg.CORSOrigins = []string{defaultWebOrigin}
		if dev {
			cfg.CORSOrigins = append(cfg.CORSOrigins, devWebOrigin)
		}
	}
	for _, o := range cfg.CORSOrigins {
		if o == "*" {
			return nil, errors.New("CORS_ORIGINS must list explicit origins; \"*\" is not allowed for credentialed endpoints")
		}
	}

	mailKey, project := os.Getenv("SCALEWAY_EMAIL_API_KEY"), os.Getenv("SCALEWAY_EMAIL_PROJECT_ID")
	switch {
	case mailKey != "" || project != "":
		m, err := mailer.NewScaleway(mailKey, project, os.Getenv("SCALEWAY_EMAIL_REGION"), getEnv("EMAIL_FROM", defaultEmailFrom))
		if err != nil {
			return nil, err
		}
		cfg.Mailer = m
	case !dev:
		return nil, errors.New("SCALEWAY_EMAIL_API_KEY and SCALEWAY_EMAIL_PROJECT_ID are required: accounts cannot be verified without email (set APP_ENV=development to log codes instead)")
	default:
		log.Println("WARNING: no email settings, verification codes are written to this log. Never run like this in production.")
	}

	return cfg, nil
}

func parseOrigins(raw string) []string {
	var out []string
	for _, o := range strings.Split(raw, ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			out = append(out, o)
		}
	}
	return out
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
