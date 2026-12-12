// Package token issues and verifies the two kinds of JWT the API uses.
//
// User tokens and business tokens are signed with the same secret, so each
// carries a distinct audience and type claim. Parsing demands both, which
// means a business token is never accepted where a user token is required
// and vice versa.
package token

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	AudienceUser     = "addrpass:user"
	AudienceBusiness = "addrpass:business"

	TypeUser     = "user"
	TypeBusiness = "business"
)

var ErrInvalid = errors.New("invalid token")

// Business is the identity carried by a business token.
type Business struct {
	ID      string
	Name    string
	Scopes  []string
	KeyID   string
	ShareID string
}

// IssueUser signs a user token.
func IssueUser(secret, userID string, ttl time.Duration) (string, error) {
	now := time.Now()
	return sign(secret, jwt.MapClaims{
		"sub":  userID,
		"aud":  AudienceUser,
		"type": TypeUser,
		"iat":  now.Unix(),
		"exp":  now.Add(ttl).Unix(),
	})
}

// IssueBusiness signs a business token.
func IssueBusiness(secret string, b Business, ttl time.Duration) (string, error) {
	now := time.Now()
	claims := jwt.MapClaims{
		"sub":           b.ID,
		"aud":           AudienceBusiness,
		"type":          TypeBusiness,
		"business_name": b.Name,
		"scopes":        b.Scopes,
		"iat":           now.Unix(),
		"exp":           now.Add(ttl).Unix(),
	}
	if b.KeyID != "" {
		claims["key_id"] = b.KeyID
	}
	if b.ShareID != "" {
		claims["share_id"] = b.ShareID
	}
	return sign(secret, claims)
}

func sign(secret string, claims jwt.MapClaims) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
}

// ParseUser verifies a user token and returns the user id.
func ParseUser(secret, raw string) (string, error) {
	claims, err := parse(secret, raw, AudienceUser, TypeUser)
	if err != nil {
		return "", err
	}
	return claims["sub"].(string), nil
}

// ParseBusiness verifies a business token and returns the business identity.
func ParseBusiness(secret, raw string) (*Business, error) {
	claims, err := parse(secret, raw, AudienceBusiness, TypeBusiness)
	if err != nil {
		return nil, err
	}
	b := &Business{ID: claims["sub"].(string)}
	b.Name, _ = claims["business_name"].(string)
	b.KeyID, _ = claims["key_id"].(string)
	b.ShareID, _ = claims["share_id"].(string)
	if list, ok := claims["scopes"].([]interface{}); ok {
		for _, v := range list {
			if s, ok := v.(string); ok {
				b.Scopes = append(b.Scopes, s)
			}
		}
	}
	return b, nil
}

func parse(secret, raw, audience, typ string) (jwt.MapClaims, error) {
	if raw == "" {
		return nil, ErrInvalid
	}
	claims := jwt.MapClaims{}
	tok, err := jwt.ParseWithClaims(raw, claims,
		func(*jwt.Token) (interface{}, error) { return []byte(secret), nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithAudience(audience),
		jwt.WithExpirationRequired(),
	)
	if err != nil || !tok.Valid {
		return nil, ErrInvalid
	}
	if t, _ := claims["type"].(string); t != typ {
		return nil, ErrInvalid
	}
	if sub, _ := claims["sub"].(string); sub == "" {
		return nil, ErrInvalid
	}
	return claims, nil
}

// Bearer extracts the bearer token from the Authorization header, or "".
func Bearer(r *http.Request) string {
	parts := strings.SplitN(r.Header.Get("Authorization"), " ", 2)
	if len(parts) != 2 || parts[0] != "Bearer" {
		return ""
	}
	return strings.TrimSpace(parts[1])
}
