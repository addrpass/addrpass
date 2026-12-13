// Package router wires services, handlers and middleware into the HTTP API.
// It is shared by cmd/server and the handler tests so both exercise the same routes.
package router

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/config"
	"github.com/addrpass/addrpass/apps/api/internal/handler"
	"github.com/addrpass/addrpass/apps/api/internal/mailer"
	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/service"
	"github.com/addrpass/addrpass/apps/api/internal/stripeapi"
)

// Options tune the router for non-production callers.
type Options struct {
	// DisableRateLimit turns the per-IP limiters off (tests issue many
	// requests from one address).
	DisableRateLimit bool
	// DisableRequestLog turns the access logger off.
	DisableRequestLog bool
	// Webhooks overrides the webhook delivery guards (tests only).
	Webhooks *service.WebhookOptions
	// Mailer overrides the configured email sender (tests only).
	Mailer mailer.Mailer
}

// stripeClient is nil when the server has no key: billing is then off.
func stripeClient(cfg *config.Config) *stripeapi.Client {
	if cfg.Stripe.SecretKey == "" {
		return nil
	}
	return stripeapi.New(cfg.Stripe.SecretKey, cfg.Stripe.APIBase)
}

// App is the assembled API.
type App struct {
	Handler  http.Handler
	Vault    *service.AddressVault
	Webhooks *service.WebhookService
	Auth     *service.AuthService
}

// New builds the API on top of a connected, migrated database.
func New(cfg *config.Config, pool *pgxpool.Pool, opts Options) *App {
	// Services
	vault := service.NewAddressVault(pool, cfg.AddressKEK)
	webhookOpts := service.WebhookOptions{AllowInsecureHTTP: cfg.IsDevelopment()}
	if opts.Webhooks != nil {
		webhookOpts = *opts.Webhooks
	}

	mail := opts.Mailer
	if mail == nil {
		mail = cfg.Mailer
	}
	if mail == nil {
		mail = mailer.Log{}
	}

	authSvc := service.NewAuthService(pool, cfg.JWTSecret, mail)
	addressSvc := service.NewAddressService(pool, vault)
	shareSvc := service.NewShareService(pool, vault)
	businessSvc := service.NewBusinessService(pool, cfg.JWTSecret)
	webhookSvc := service.NewWebhookService(pool, webhookOpts)
	delegationSvc := service.NewDelegationService(pool)
	labelSvc := service.NewLabelService(pool, vault)
	oauthSvc := service.NewOAuthService(pool, cfg.JWTSecret)
	billingSvc := service.NewBillingService(pool)
	requestSvc := service.NewRequestService(pool, vault)
	subscriptionSvc := service.NewSubscriptionService(pool, stripeClient(cfg), service.SubscriptionOptions{
		WebhookSecret:       cfg.Stripe.WebhookSecret,
		PortalConfiguration: cfg.Stripe.PortalConfiguration,
		AutomaticTax:        cfg.Stripe.AutomaticTax,
		WebURL:              cfg.WebURL,
	})
	// An account with a subscription is only removed once Stripe has stopped charging for it.
	authSvc.BeforeDelete = subscriptionSvc.CancelFor

	// Handlers
	authH := handler.NewAuthHandler(authSvc)
	addressH := handler.NewAddressHandler(addressSvc)
	shareH := handler.NewShareHandler(shareSvc, webhookSvc, cfg.JWTSecret)
	businessH := handler.NewBusinessHandler(businessSvc)
	webhookH := handler.NewWebhookHandler(webhookSvc)
	delegationH := handler.NewDelegationHandler(delegationSvc)
	labelH := handler.NewLabelHandler(labelSvc, webhookSvc, cfg.BaseURL)
	oauthH := handler.NewOAuthHandler(oauthSvc, addressSvc)
	billingH := handler.NewBillingHandler(billingSvc, subscriptionSvc)
	requestH := handler.NewRequestHandler(requestSvc, webhookSvc)

	// Rate limiters
	limit := func(n int) func(http.Handler) http.Handler {
		if opts.DisableRateLimit {
			return func(next http.Handler) http.Handler { return next }
		}
		return middleware.NewRateLimiter(n, time.Minute).Handler
	}
	publicLimit := limit(60)   // 60 req/min for public endpoints
	authLimit := limit(10)     // 10 req/min for login/register/token
	resolveLimit := limit(120) // 120 req/min for token resolution and scans

	r := chi.NewRouter()

	if !opts.DisableRequestLog {
		r.Use(chimw.Logger)
	}
	r.Use(chimw.Recoverer)
	r.Use(observability.Middleware) // inside Recoverer: report, then let it answer 500
	// Note: chi's RealIP middleware is deliberately not used. It overwrites
	// RemoteAddr with whatever X-Forwarded-For / X-Real-IP the client sent;
	// middleware.ClientIP decides when a forwarded address can be trusted.
	r.Use(corsMiddleware(cfg.CORSOrigins))

	// Health check
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"status":"ok"}`))
	})
	// For the uptime monitor: also asks the database, which /health does not.
	r.Get("/health/deep", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if err := pool.Ping(ctx); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			w.Write([]byte(`{"status":"down","database":"unreachable"}`))
			return
		}
		w.Write([]byte(`{"status":"ok","database":"ok"}`))
	})

	// Public plan info
	r.Get("/api/v1/plans", billingH.GetPlanLimits)

	// Stripe's events. Not rate limited: Stripe sends bursts, and each event
	// is checked against the endpoint's signing secret before anything else.
	r.Post("/api/v1/stripe/webhook", billingH.StripeWebhook)

	// Public routes (rate limited)
	r.Group(func(r chi.Router) {
		r.Use(authLimit)
		r.Post("/api/v1/auth/register", authH.Register)
		r.Post("/api/v1/auth/login", authH.Login)
		r.Post("/api/v1/auth/forgot-password", authH.ForgotPassword)
		r.Post("/api/v1/auth/reset-password", authH.ResetPassword)
	})

	// Session check and profile. The web app calls /auth/me on every page
	// load, so it gets the public limit: under the sign-in limit a few quick
	// reloads would lock a signed-in user out.
	r.Group(func(r chi.Router) {
		r.Use(publicLimit)
		r.Use(middleware.Auth(cfg.JWTSecret))
		r.Get("/api/v1/auth/me", authH.Me)
		r.Patch("/api/v1/auth/me", authH.UpdateMe)
	})

	// Signed in, email not necessarily verified yet. These take a password or
	// a code, so they keep the strict limit.
	r.Group(func(r chi.Router) {
		r.Use(authLimit)
		r.Use(middleware.Auth(cfg.JWTSecret))
		r.Delete("/api/v1/auth/me", authH.DeleteMe)
		r.Post("/api/v1/auth/password", authH.ChangePassword)
		r.Post("/api/v1/auth/verify-email", authH.VerifyEmail)
		r.Post("/api/v1/auth/resend-verification", authH.ResendVerification)
	})

	// OAuth endpoints (rate limited)
	r.Group(func(r chi.Router) {
		r.Use(authLimit)
		r.Post("/api/v1/oauth/token", func(w http.ResponseWriter, r *http.Request) {
			// Both grants share one endpoint: peek at grant_type, then dispatch.
			var peek struct {
				GrantType string `json:"grant_type"`
			}
			body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
			r.Body.Close()
			if err != nil || json.Unmarshal(body, &peek) != nil {
				http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(body))

			if peek.GrantType == "authorization_code" {
				oauthH.Exchange(w, r)
			} else {
				businessH.OAuthToken(w, r)
			}
		})
	})

	// Token resolution — public but rate limited. The PIN travels in the
	// X-AddrPass-Pin header; an optional business token in Authorization.
	r.Group(func(r chi.Router) {
		r.Use(resolveLimit)
		r.Get("/api/v1/resolve/{token}", shareH.Resolve)
	})

	// QR code and label images — public, cached
	r.Group(func(r chi.Router) {
		r.Use(publicLimit)
		r.Get("/api/v1/qr/{token}", shareH.QRCode)
		r.Get("/api/v1/labels/{reference}/image", labelH.GetLabelImage)
	})

	// Address request links — what the holder of a link sees before answering.
	r.Group(func(r chi.Router) {
		r.Use(publicLimit)
		r.Get("/api/v1/request-links/{token}", requestH.Link)
		r.Get("/api/v1/request-links/{token}/qr", requestH.QRCode)
	})

	// Protected routes (user token only)
	r.Group(func(r chi.Router) {
		r.Use(middleware.Auth(cfg.JWTSecret))
		r.Use(authH.RequireVerified)

		// Addresses
		r.Post("/api/v1/addresses", addressH.Create)
		r.Get("/api/v1/addresses", addressH.List)
		r.Get("/api/v1/addresses/{id}", addressH.Get)
		r.Put("/api/v1/addresses/{id}", addressH.Update)
		r.Delete("/api/v1/addresses/{id}", addressH.Delete)

		// Shares
		r.Post("/api/v1/shares", shareH.Create)
		r.Get("/api/v1/shares", shareH.List)
		r.Patch("/api/v1/shares/{id}/revoke", shareH.Revoke)
		r.Delete("/api/v1/shares/{id}", shareH.Delete)
		r.Get("/api/v1/shares/{id}/accesses", shareH.AccessLogs)
		r.Get("/api/v1/activity", shareH.Activity)

		// Address requests: the collector's side, and answering a link
		r.Post("/api/v1/requests", requestH.Create)
		r.Get("/api/v1/requests", requestH.List)
		r.Get("/api/v1/requests/{id}", requestH.Get)
		r.Patch("/api/v1/requests/{id}/close", requestH.Close)
		r.Delete("/api/v1/requests/{id}", requestH.Delete)
		r.Get("/api/v1/requests/{id}/answers/{shareId}", requestH.ReadAnswer)
		r.Get("/api/v1/requests/{id}/export", requestH.Export)
		r.Post("/api/v1/request-links/{token}/answer", requestH.Answer)

		// Businesses
		r.Post("/api/v1/businesses", businessH.CreateBusiness)
		r.Get("/api/v1/businesses", businessH.ListBusinesses)
		r.Post("/api/v1/businesses/{businessId}/api-keys", businessH.CreateAPIKey)
		r.Get("/api/v1/businesses/{businessId}/api-keys", businessH.ListAPIKeys)
		r.Patch("/api/v1/api-keys/{keyId}/revoke", businessH.RevokeAPIKey)
		r.Get("/api/v1/businesses/{businessId}/labels", labelH.ListForBusiness)
		r.Get("/api/v1/businesses/{businessId}/grants", delegationH.ListGrants)

		// Webhooks
		r.Post("/api/v1/webhooks", webhookH.Create)
		r.Get("/api/v1/webhooks", webhookH.List)
		r.Delete("/api/v1/webhooks/{id}", webhookH.Delete)
		r.Get("/api/v1/webhooks/{id}/deliveries", webhookH.Deliveries)

		// Delegations (owner view)
		r.Get("/api/v1/shares/{shareId}/delegations", delegationH.ListForShare)
		r.Patch("/api/v1/delegations/{id}/revoke", delegationH.Revoke)

		// Billing & Usage
		r.Get("/api/v1/billing/usage", billingH.GetUsage)
		r.Post("/api/v1/billing/checkout", billingH.Checkout)
		r.Post("/api/v1/billing/portal", billingH.Portal)
		r.Post("/api/v1/billing/refresh", billingH.Refresh)

		// OAuth apps
		r.Post("/api/v1/businesses/{businessId}/oauth-apps", oauthH.CreateApp)
		r.Get("/api/v1/businesses/{businessId}/oauth-apps", oauthH.ListApps)
		r.Patch("/api/v1/oauth-apps/{appId}/revoke", oauthH.RevokeApp)

		// OAuth consent flow (user must be logged in)
		r.Get("/api/v1/oauth/authorize", oauthH.Authorize)
		r.Post("/api/v1/oauth/consent", oauthH.Consent)
	})

	// Routes open to the share owner (user token) or to a business holding a
	// grant on the share (business token).
	r.Group(func(r chi.Router) {
		r.Use(middleware.AuthEither(cfg.JWTSecret))
		r.Post("/api/v1/delegations", delegationH.Create)
		r.Post("/api/v1/labels", labelH.Create)
	})

	// Carrier routes (business token only)
	r.Group(func(r chi.Router) {
		r.Use(resolveLimit)
		r.Use(middleware.BusinessAuth(cfg.JWTSecret))
		r.Patch("/api/v1/labels/{reference}", labelH.SetWindow)
		r.Post("/api/v1/labels/{reference}/scan", labelH.Scan)
		r.Post("/api/v1/labels/{reference}/delivered", labelH.Delivered)
	})

	// Embeddable widget JS (public, cached)
	r.Get("/widget.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript")
		w.Header().Set("Cache-Control", "public, max-age=3600")
		w.Write([]byte(WidgetJS))
	})

	return &App{Handler: r, Vault: vault, Webhooks: webhookSvc, Auth: authSvc}
}

// corsMiddleware applies one of two policies:
//
//   - The public, token-addressed endpoints (resolve, QR, widget) answer any
//     origin, without credentials: they are called from third-party pages.
//   - Everything else only answers the configured web origins (CORS_ORIGINS).
//     Credentials are allowed there, which is safe precisely because the
//     origin list is explicit and never "*".
func corsMiddleware(origins []string) func(http.Handler) http.Handler {
	methods := []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}

	restricted := cors.Handler(cors.Options{
		AllowedOrigins:   origins,
		AllowedMethods:   methods,
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	})
	open := cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type", handler.PinHeader},
		AllowCredentials: false,
		MaxAge:           300,
	})

	return func(next http.Handler) http.Handler {
		restrictedNext, openNext := restricted(next), open(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if isOpenCORSPath(r.URL.Path) {
				openNext.ServeHTTP(w, r)
				return
			}
			restrictedNext.ServeHTTP(w, r)
		})
	}
}

func isOpenCORSPath(path string) bool {
	return path == "/widget.js" ||
		strings.HasPrefix(path, "/api/v1/resolve/") ||
		strings.HasPrefix(path, "/api/v1/qr/")
}
