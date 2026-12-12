package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

var (
	ErrOAuthAppNotFound    = errors.New("oauth app not found")
	ErrInvalidRedirectURI  = errors.New("invalid redirect_uri")
	ErrAuthCodeNotFound    = errors.New("authorization code not found")
	ErrAuthCodeExpired     = errors.New("authorization code expired")
	ErrAuthCodeUsed        = errors.New("authorization code already used")
	ErrClientMismatch      = errors.New("client_id does not match")
	ErrRedirectURIMismatch = errors.New("redirect_uri does not match")
)

type OAuthService struct {
	db        *pgxpool.Pool
	jwtSecret string
}

func NewOAuthService(db *pgxpool.Pool, jwtSecret string) *OAuthService {
	return &OAuthService{db: db, jwtSecret: jwtSecret}
}

// CreateApp registers an OAuth application for a business.
func (s *OAuthService) CreateApp(ctx context.Context, userID, businessID string, req model.CreateOAuthAppRequest) (*model.CreateOAuthAppResponse, error) {
	// Verify business ownership
	var count int
	err := s.db.QueryRow(ctx, `SELECT COUNT(*) FROM businesses WHERE id = $1 AND owner_id = $2`, businessID, userID).Scan(&count)
	if err != nil || count == 0 {
		return nil, ErrBusinessNotFound
	}

	clientID, err := generateClientID()
	if err != nil {
		return nil, err
	}
	clientSecret, err := generateClientSecret()
	if err != nil {
		return nil, err
	}
	secretHash, err := bcrypt.GenerateFromPassword([]byte(clientSecret), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	var app model.OAuthApp
	err = s.db.QueryRow(ctx,
		`INSERT INTO oauth_apps (business_id, name, logo_url, redirect_uris, client_id, client_secret_hash)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING id, business_id, name, logo_url, redirect_uris, client_id, active, created_at`,
		businessID, req.Name, req.LogoURL, req.RedirectURIs, clientID, string(secretHash),
	).Scan(&app.ID, &app.BusinessID, &app.Name, &app.LogoURL, &app.RedirectURIs, &app.ClientID, &app.Active, &app.CreatedAt)
	if err != nil {
		return nil, err
	}

	return &model.CreateOAuthAppResponse{App: app, ClientSecret: clientSecret}, nil
}

const oauthAppColumns = `id, business_id, name, logo_url, redirect_uris, client_id, active, created_at`

// ListApps returns the OAuth apps of a business the user owns, newest first.
// The client secret is stored only as a hash and is never part of an app.
func (s *OAuthService) ListApps(ctx context.Context, userID, businessID string) ([]model.OAuthApp, error) {
	if err := ownsBusiness(ctx, s.db, userID, businessID); err != nil {
		return nil, err
	}

	rows, err := s.db.Query(ctx,
		`SELECT `+oauthAppColumns+` FROM oauth_apps WHERE business_id = $1 ORDER BY created_at DESC, id DESC`,
		businessID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	apps := []model.OAuthApp{}
	for rows.Next() {
		var app model.OAuthApp
		if err := rows.Scan(&app.ID, &app.BusinessID, &app.Name, &app.LogoURL, &app.RedirectURIs, &app.ClientID, &app.Active, &app.CreatedAt); err != nil {
			return nil, err
		}
		apps = append(apps, app)
	}
	return apps, rows.Err()
}

// RevokeApp deactivates an OAuth app of one of the user's businesses. A
// revoked app can no longer start the consent flow, and authorization codes
// it was already given can no longer be exchanged.
func (s *OAuthService) RevokeApp(ctx context.Context, userID, appID string) error {
	result, err := s.db.Exec(ctx,
		`UPDATE oauth_apps SET active = FALSE
		 WHERE id = $1 AND business_id IN (SELECT id FROM businesses WHERE owner_id = $2)`,
		appID, userID,
	)
	if err != nil {
		if isInvalidInput(err) {
			return ErrOAuthAppNotFound
		}
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrOAuthAppNotFound
	}
	return nil
}

// GetAppByClientID returns the OAuth app for display on the consent screen.
func (s *OAuthService) GetAppByClientID(ctx context.Context, clientID string) (*model.OAuthApp, error) {
	var app model.OAuthApp
	err := s.db.QueryRow(ctx,
		`SELECT id, business_id, name, logo_url, redirect_uris, client_id, active, created_at
		 FROM oauth_apps WHERE client_id = $1 AND active = TRUE`,
		clientID,
	).Scan(&app.ID, &app.BusinessID, &app.Name, &app.LogoURL, &app.RedirectURIs, &app.ClientID, &app.Active, &app.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrOAuthAppNotFound
		}
		return nil, err
	}
	return &app, nil
}

// ValidateRedirectURI checks that the redirect URI is registered for the app.
func (s *OAuthService) ValidateRedirectURI(app *model.OAuthApp, redirectURI string) error {
	for _, uri := range app.RedirectURIs {
		if uri == redirectURI {
			return nil
		}
	}
	return ErrInvalidRedirectURI
}

// CreateAuthorizationCode creates a short-lived authorization code after user consent.
func (s *OAuthService) CreateAuthorizationCode(ctx context.Context, userID string, req model.ConsentRequest) (string, error) {
	app, err := s.GetAppByClientID(ctx, req.ClientID)
	if err != nil {
		return "", err
	}
	if err := s.ValidateRedirectURI(app, req.RedirectURI); err != nil {
		return "", err
	}

	// The address must be one of the consenting user's own.
	var owned bool
	err = s.db.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM addresses WHERE id = $1 AND user_id = $2)`, req.AddressID, userID,
	).Scan(&owned)
	if err != nil && !isInvalidInput(err) {
		return "", err
	}
	if !owned {
		return "", ErrAddressNotFound
	}

	// Exchanging the code creates a pass for the user, so the plan's pass
	// allowance is checked here, where the user can still be told.
	if err := shareAllowance(ctx, s.db, userID, false); err != nil {
		return "", err
	}

	code, err := generateAuthCode()
	if err != nil {
		return "", err
	}

	scope := req.Scope
	if scope == "" {
		scope = "full"
	}
	if !validScope(model.ShareScope(scope)) {
		return "", ErrInvalidScope
	}

	_, err = s.db.Exec(ctx,
		`INSERT INTO authorization_codes (code, client_id, business_id, user_id, address_id, scope, redirect_uri, state, expires_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
		code, app.ClientID, app.BusinessID, userID, req.AddressID, scope, req.RedirectURI, req.State,
		time.Now().Add(10*time.Minute),
	)
	if err != nil {
		return "", err
	}

	return code, nil
}

// ExchangeCode exchanges an authorization code for an access token and creates a share.
func (s *OAuthService) ExchangeCode(ctx context.Context, req model.TokenExchangeRequest) (*model.TokenExchangeResponse, error) {
	// Look up the authorization code
	var ac model.AuthorizationCode
	var businessName string
	err := s.db.QueryRow(ctx,
		`SELECT ac.id, ac.code, ac.client_id, ac.business_id, ac.user_id, ac.address_id, ac.scope, ac.redirect_uri, ac.state, ac.expires_at, ac.used, b.name
		 FROM authorization_codes ac JOIN businesses b ON ac.business_id = b.id
		 WHERE ac.code = $1`,
		req.Code,
	).Scan(&ac.ID, &ac.Code, &ac.ClientID, &ac.BusinessID, &ac.UserID, &ac.AddressID, &ac.Scope, &ac.RedirectURI, &ac.State, &ac.ExpiresAt, &ac.Used, &businessName)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrAuthCodeNotFound
		}
		return nil, err
	}

	if ac.Used {
		return nil, ErrAuthCodeUsed
	}
	if time.Now().After(ac.ExpiresAt) {
		return nil, ErrAuthCodeExpired
	}

	// The code can only be redeemed by the app it was issued to, and only
	// while that app is active.
	if req.ClientID != ac.ClientID {
		return nil, ErrClientMismatch
	}
	var secretHash string
	err = s.db.QueryRow(ctx,
		`SELECT client_secret_hash FROM oauth_apps WHERE client_id = $1 AND business_id = $2 AND active = TRUE`,
		ac.ClientID, ac.BusinessID,
	).Scan(&secretHash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrOAuthAppNotFound
		}
		return nil, err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(secretHash), []byte(req.ClientSecret)); err != nil {
		return nil, ErrInvalidClient
	}
	if req.RedirectURI != ac.RedirectURI {
		return nil, ErrRedirectURIMismatch
	}

	shareToken, err := generateToken()
	if err != nil {
		return nil, err
	}

	// Spending the code and creating the share succeed or fail together, under
	// a lock on the user row so the plan's pass allowance holds.
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if err := shareAllowance(ctx, tx, ac.UserID, true); err != nil {
		return nil, err
	}

	// Mark the code as used atomically: of two concurrent exchanges only one wins.
	tag, err := tx.Exec(ctx, `UPDATE authorization_codes SET used = TRUE WHERE id = $1 AND used = FALSE`, ac.ID)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrAuthCodeUsed
	}

	// Create a share on behalf of the user
	var shareID string
	err = tx.QueryRow(ctx,
		`INSERT INTO shares (address_id, user_id, token, access_type, scope, delegated_to_business_id)
		 VALUES ($1, $2, $3, 'authenticated', $4, $5)
		 RETURNING id`,
		ac.AddressID, ac.UserID, shareToken, ac.Scope, ac.BusinessID,
	).Scan(&shareID)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	// Generate a business access token
	expiresIn := 86400 // 24 hours
	signed, err := token.IssueBusiness(s.jwtSecret, token.Business{
		ID: ac.BusinessID, Name: businessName, Scopes: []string{string(ac.Scope)}, ShareID: shareID,
	}, time.Duration(expiresIn)*time.Second)
	if err != nil {
		return nil, err
	}

	return &model.TokenExchangeResponse{
		AccessToken: signed,
		TokenType:   "Bearer",
		ExpiresIn:   expiresIn,
		Scope:       string(ac.Scope),
		ShareToken:  shareToken,
	}, nil
}

func generateAuthCode() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return fmt.Sprintf("apc_%s", base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(b)), nil
}
