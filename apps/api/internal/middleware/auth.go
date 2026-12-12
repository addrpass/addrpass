package middleware

import (
	"context"
	"net/http"

	"github.com/addrpass/addrpass/apps/api/internal/token"
)

type contextKey string

const (
	UserIDKey   contextKey = "user_id"
	BusinessKey contextKey = "business"
)

func unauthorized(w http.ResponseWriter, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusUnauthorized)
	w.Write([]byte(`{"error":"` + msg + `"}`))
}

func bearer(w http.ResponseWriter, r *http.Request) (string, bool) {
	if r.Header.Get("Authorization") == "" {
		unauthorized(w, "missing authorization header")
		return "", false
	}
	raw := token.Bearer(r)
	if raw == "" {
		unauthorized(w, "invalid authorization format")
		return "", false
	}
	return raw, true
}

// Auth requires a user token. Business tokens are rejected.
func Auth(jwtSecret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, ok := bearer(w, r)
			if !ok {
				return
			}
			userID, err := token.ParseUser(jwtSecret, raw)
			if err != nil {
				unauthorized(w, "invalid token")
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), UserIDKey, userID)))
		})
	}
}

// BusinessAuth requires a business token. User tokens are rejected.
func BusinessAuth(jwtSecret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, ok := bearer(w, r)
			if !ok {
				return
			}
			biz, err := token.ParseBusiness(jwtSecret, raw)
			if err != nil {
				unauthorized(w, "invalid business token")
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), BusinessKey, biz)))
		})
	}
}

// AuthEither accepts a user token or a business token and records which one
// it was; handlers branch on GetBusiness / GetUserID. Exactly one is set.
func AuthEither(jwtSecret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, ok := bearer(w, r)
			if !ok {
				return
			}
			ctx := r.Context()
			if userID, err := token.ParseUser(jwtSecret, raw); err == nil {
				ctx = context.WithValue(ctx, UserIDKey, userID)
			} else if biz, err := token.ParseBusiness(jwtSecret, raw); err == nil {
				ctx = context.WithValue(ctx, BusinessKey, biz)
			} else {
				unauthorized(w, "invalid token")
				return
			}
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func GetUserID(ctx context.Context) string {
	if v, ok := ctx.Value(UserIDKey).(string); ok {
		return v
	}
	return ""
}

// GetBusiness returns the authenticated business, or nil.
func GetBusiness(ctx context.Context) *token.Business {
	if v, ok := ctx.Value(BusinessKey).(*token.Business); ok {
		return v
	}
	return nil
}
