package config

import (
	"encoding/base64"
	"reflect"
	"strings"
	"testing"
)

func setEnv(t *testing.T, kv map[string]string) {
	t.Helper()
	for _, k := range []string{"APP_ENV", "JWT_SECRET", "ADDRESS_KEK", "CORS_ORIGINS", "SCALEWAY_EMAIL_API_KEY", "SCALEWAY_EMAIL_PROJECT_ID", "SCALEWAY_EMAIL_REGION", "EMAIL_FROM"} {
		t.Setenv(k, kv[k])
	}
}

var goodKEK = base64.StdEncoding.EncodeToString([]byte(strings.Repeat("k", 32)))

func TestLoadRefusesMissingSecretsOutsideDevelopment(t *testing.T) {
	cases := map[string]map[string]string{
		"nothing set":         {},
		"no kek":              {"JWT_SECRET": "a-real-secret-value"},
		"no jwt secret":       {"ADDRESS_KEK": goodKEK},
		"placeholder secret":  {"JWT_SECRET": "dev-secret-change-in-production", "ADDRESS_KEK": goodKEK},
		"example secret":      {"JWT_SECRET": "change-me-in-production", "ADDRESS_KEK": goodKEK},
		"dev kek in prod":     {"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": devAddressKEK},
		"short kek":           {"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": "c2hvcnQ="},
		"production explicit": {"APP_ENV": "production"},
		"wildcard cors":       {"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": goodKEK, "CORS_ORIGINS": "*", "SCALEWAY_EMAIL_API_KEY": "k", "SCALEWAY_EMAIL_PROJECT_ID": "p"},
		"no email settings":   {"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": goodKEK},
		"email key only":      {"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": goodKEK, "SCALEWAY_EMAIL_API_KEY": "k"},
		"bad from address":    {"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": goodKEK, "SCALEWAY_EMAIL_API_KEY": "k", "SCALEWAY_EMAIL_PROJECT_ID": "p", "EMAIL_FROM": "nope"},
	}
	for name, env := range cases {
		t.Run(name, func(t *testing.T) {
			setEnv(t, env)
			if cfg, err := Load(); err == nil {
				t.Fatalf("expected error, got config %+v", cfg)
			}
		})
	}
}

func TestLoadProduction(t *testing.T) {
	setEnv(t, map[string]string{"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": goodKEK, "SCALEWAY_EMAIL_API_KEY": "k", "SCALEWAY_EMAIL_PROJECT_ID": "p"})
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Mailer == nil {
		t.Fatal("expected a mailer")
	}
	if len(cfg.AddressKEK) != 32 || cfg.JWTSecret != "a-real-secret-value" {
		t.Fatalf("unexpected config: %+v", cfg)
	}
	if !reflect.DeepEqual(cfg.CORSOrigins, []string{"https://addrpass.com"}) {
		t.Fatalf("unexpected default origins: %v", cfg.CORSOrigins)
	}
}

func TestLoadDevelopmentFallbacks(t *testing.T) {
	setEnv(t, map[string]string{"APP_ENV": "development"})
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.JWTSecret == "" || len(cfg.AddressKEK) != 32 {
		t.Fatalf("expected development fallbacks, got %+v", cfg)
	}
	if !reflect.DeepEqual(cfg.CORSOrigins, []string{"https://addrpass.com", "http://localhost:3000"}) {
		t.Fatalf("unexpected development origins: %v", cfg.CORSOrigins)
	}
}

func TestLoadCORSOrigins(t *testing.T) {
	setEnv(t, map[string]string{
		"JWT_SECRET": "a-real-secret-value", "ADDRESS_KEK": goodKEK,
		"SCALEWAY_EMAIL_API_KEY": "k", "SCALEWAY_EMAIL_PROJECT_ID": "p",
		"CORS_ORIGINS": " https://a.example/ , https://b.example,, ",
	})
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(cfg.CORSOrigins, []string{"https://a.example", "https://b.example"}) {
		t.Fatalf("unexpected origins: %v", cfg.CORSOrigins)
	}
}
