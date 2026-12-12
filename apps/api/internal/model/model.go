package model

import "time"

type User struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	PasswordHash  string    `json:"-"`
	Name          string    `json:"name"`
	EmailVerified bool      `json:"email_verified"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type VerifyEmailRequest struct {
	Code string `json:"code"`
}

type ForgotPasswordRequest struct {
	Email string `json:"email"`
}

type ResetPasswordRequest struct {
	Email    string `json:"email"`
	Code     string `json:"code"`
	Password string `json:"password"`
}

// UpdateProfileRequest changes the account's display name.
type UpdateProfileRequest struct {
	Name *string `json:"name"`
}

type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// DeleteAccountRequest confirms account deletion with the current password.
type DeleteAccountRequest struct {
	Password string `json:"password"`
}

type Address struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	Label     string    `json:"label"`
	Recipient string    `json:"recipient,omitempty"`
	Line1     string    `json:"line1"`
	Line2     string    `json:"line2,omitempty"`
	City      string    `json:"city"`
	State     string    `json:"state,omitempty"`
	PostCode  string    `json:"post_code"`
	Country   string    `json:"country"`
	Phone     string    `json:"phone,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type ShareAccess string

const (
	ShareAccessPublic        ShareAccess = "public"
	ShareAccessAuthenticated ShareAccess = "authenticated"
)

type ShareScope string

const (
	ScopeFull     ShareScope = "full"
	ScopeDelivery ShareScope = "delivery"
	ScopeZone     ShareScope = "zone"
	ScopeVerify   ShareScope = "verify"
)

type Share struct {
	ID          string      `json:"id"`
	AddressID   string      `json:"address_id"`
	UserID      string      `json:"user_id"`
	Token       string      `json:"token"`
	AccessType  ShareAccess `json:"access_type"`
	Scope       ShareScope  `json:"scope"`
	HasPin      bool        `json:"has_pin"`
	ExpiresAt   *time.Time  `json:"expires_at,omitempty"`
	MaxAccesses *int        `json:"max_accesses,omitempty"`
	AccessCount int         `json:"access_count"`
	Active      bool        `json:"active"`
	CreatedAt   time.Time   `json:"created_at"`
	// Set on a pass that answers an address request: only the person who
	// asked (HeldBy) can read it. Filled in by the list endpoint.
	RequestID    string `json:"request_id,omitempty"`
	RequestTitle string `json:"request_title,omitempty"`
	HeldBy       string `json:"held_by,omitempty"`
}

// Access log event kinds and outcomes.
const (
	AccessEventResolve   = "resolve"
	AccessEventScan      = "scan"
	AccessEventDelivered = "delivered"
	AccessEventExport    = "export"

	OutcomeAllowed = "allowed"
	OutcomeRefused = "refused"
)

// AccessLog is one entry of a share's audit trail: who touched it, when,
// on behalf of which party, and whether the attempt was allowed.
type AccessLog struct {
	ID             string    `json:"id"`
	ShareID        string    `json:"share_id"`
	Event          string    `json:"event"`
	Outcome        string    `json:"outcome"`
	Reason         string    `json:"reason,omitempty"`
	IP             string    `json:"ip"`
	UserAgent      string    `json:"user_agent"`
	Country        string    `json:"country,omitempty"`
	BusinessID     string    `json:"business_id,omitempty"`
	BusinessName   string    `json:"business_name,omitempty"`
	ReaderName     string    `json:"reader_name,omitempty"`
	CourierID      string    `json:"courier_id,omitempty"`
	LabelReference string    `json:"label_reference,omitempty"`
	AccessAt       time.Time `json:"access_at"`
}

// ActivityEntry is an access log entry in the account-wide activity feed,
// with the address the share points at.
type ActivityEntry struct {
	AccessLog
	AddressID string `json:"address_id"`
}

// Business & API key types

type Business struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	OwnerID   string    `json:"owner_id"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type APIKey struct {
	ID               string     `json:"id"`
	BusinessID       string     `json:"business_id"`
	ClientID         string     `json:"client_id"`
	Name             string     `json:"name"`
	Scopes           []string   `json:"scopes"`
	RateLimitPerHour int        `json:"rate_limit_per_hour"`
	Active           bool       `json:"active"`
	LastUsedAt       *time.Time `json:"last_used_at,omitempty"`
	CreatedAt        time.Time  `json:"created_at"`
}

type Webhook struct {
	ID              string     `json:"id"`
	UserID          string     `json:"user_id"`
	URL             string     `json:"url"`
	Secret          string     `json:"secret,omitempty"`
	Events          []string   `json:"events"`
	Active          bool       `json:"active"`
	FailureCount    int        `json:"failure_count"`
	LastTriggeredAt *time.Time `json:"last_triggered_at,omitempty"`
	CreatedAt       time.Time  `json:"created_at"`
}

// WebhookDelivery is one delivery attempt as shown to the webhook's owner.
// The payload and the endpoint's response body are deliberately left out.
type WebhookDelivery struct {
	ID          string    `json:"id"`
	Event       string    `json:"event"`
	StatusCode  *int      `json:"status_code"` // null when no HTTP response was received
	Success     bool      `json:"success"`
	AttemptedAt time.Time `json:"attempted_at"`
}

// Request/Response types

type RegisterRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Name     string `json:"name"`
}

type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type AuthResponse struct {
	Token string `json:"token"`
	User  User   `json:"user"`
}

type CreateAddressRequest struct {
	Label     string `json:"label"`
	Recipient string `json:"recipient,omitempty"`
	Line1     string `json:"line1"`
	Line2     string `json:"line2,omitempty"`
	City      string `json:"city"`
	State     string `json:"state,omitempty"`
	PostCode  string `json:"post_code"`
	Country   string `json:"country"`
	Phone     string `json:"phone,omitempty"`
}

type UpdateAddressRequest struct {
	Label     *string `json:"label,omitempty"`
	Recipient *string `json:"recipient,omitempty"`
	Line1     *string `json:"line1,omitempty"`
	Line2     *string `json:"line2,omitempty"`
	City      *string `json:"city,omitempty"`
	State     *string `json:"state,omitempty"`
	PostCode  *string `json:"post_code,omitempty"`
	Country   *string `json:"country,omitempty"`
	Phone     *string `json:"phone,omitempty"`
}

type CreateShareRequest struct {
	AddressID   string      `json:"address_id"`
	AccessType  ShareAccess `json:"access_type"`
	Scope       ShareScope  `json:"scope,omitempty"`
	Pin         string      `json:"pin,omitempty"`
	ExpiresAt   *time.Time  `json:"expires_at,omitempty"`
	MaxAccesses *int        `json:"max_accesses,omitempty"`
}

type ResolveResponse struct {
	Address Address `json:"address"`
	Scope   string  `json:"scope"`
}

// Business requests

type CreateBusinessRequest struct {
	Name string `json:"name"`
}

type CreateAPIKeyRequest struct {
	Name   string   `json:"name"`
	Scopes []string `json:"scopes,omitempty"`
}

type CreateAPIKeyResponse struct {
	APIKey       APIKey `json:"api_key"`
	ClientSecret string `json:"client_secret"`
}

type OAuthTokenRequest struct {
	GrantType    string `json:"grant_type"`
	ClientID     string `json:"client_id"`
	ClientSecret string `json:"client_secret"`
}

type OAuthTokenResponse struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	ExpiresIn   int    `json:"expires_in"`
	Scope       string `json:"scope"`
}

// Webhook requests

type CreateWebhookRequest struct {
	URL    string   `json:"url"`
	Events []string `json:"events,omitempty"`
}

type WebhookEvent struct {
	Event     string      `json:"event"`
	Timestamp time.Time   `json:"timestamp"`
	Data      interface{} `json:"data"`
}

// Webhook event names.
const (
	WebhookEventAccess    = "access"
	WebhookEventScan      = "scan"
	WebhookEventDelivered = "delivered"
)

type AccessEvent struct {
	ShareID      string `json:"share_id"`
	Token        string `json:"token"`
	IP           string `json:"ip"`
	UserAgent    string `json:"user_agent"`
	BusinessName string `json:"business_name,omitempty"`
	Scope        string `json:"scope"`
}

// ScanEvent is the webhook payload for a courier scan (allowed or refused).
type ScanEvent struct {
	ShareID        string `json:"share_id"`
	LabelReference string `json:"label_reference"`
	BusinessID     string `json:"business_id"`
	BusinessName   string `json:"business_name,omitempty"`
	CourierID      string `json:"courier_id"`
	Outcome        string `json:"outcome"`
	Reason         string `json:"reason,omitempty"`
	Scope          string `json:"scope,omitempty"`
	IP             string `json:"ip"`
}

// DeliveredEvent is the webhook payload sent when a label is marked delivered.
type DeliveredEvent struct {
	ShareID        string    `json:"share_id"`
	LabelReference string    `json:"label_reference"`
	BusinessID     string    `json:"business_id"`
	BusinessName   string    `json:"business_name,omitempty"`
	CourierID      string    `json:"courier_id,omitempty"`
	DeliveredAt    time.Time `json:"delivered_at"`
}

// Delegation types

type Delegation struct {
	ID             string     `json:"id"`
	ShareID        string     `json:"share_id"`
	FromBusinessID string     `json:"from_business_id,omitempty"`
	ToBusinessID   string     `json:"to_business_id"`
	Scope          ShareScope `json:"scope"`
	ScanScope      ShareScope `json:"scan_scope,omitempty"`
	ExpiresAt      *time.Time `json:"expires_at,omitempty"`
	MaxAccesses    *int       `json:"max_accesses,omitempty"`
	AccessCount    int        `json:"access_count"`
	Active         bool       `json:"active"`
	Note           string     `json:"note,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	// Business names are filled in by the list endpoints only.
	ToBusinessName   string `json:"to_business_name,omitempty"`
	FromBusinessName string `json:"from_business_name,omitempty"`
}

// CreateDelegationRequest identifies the share by id, or by token for
// businesses that only hold the token.
type CreateDelegationRequest struct {
	ShareID      string     `json:"share_id,omitempty"`
	ShareToken   string     `json:"share_token,omitempty"`
	ToBusinessID string     `json:"to_business_id"`
	Scope        ShareScope `json:"scope,omitempty"`
	// ScanScope grants courier scans (POST /labels/{reference}/scan) up to this
	// scope inside the label's delivery window. Empty means no scanning.
	ScanScope   ShareScope `json:"scan_scope,omitempty"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	MaxAccesses *int       `json:"max_accesses,omitempty"`
	Note        string     `json:"note,omitempty"`
}

// Label types

type Label struct {
	ID            string     `json:"id"`
	ShareID       string     `json:"share_id"`
	BusinessID    string     `json:"business_id,omitempty"`
	ReferenceCode string     `json:"reference_code"`
	ZoneCode      string     `json:"zone_code"`
	Format        string     `json:"format"`
	WindowStart   *time.Time `json:"window_start,omitempty"`
	WindowEnd     *time.Time `json:"window_end,omitempty"`
	DeliveredAt   *time.Time `json:"delivered_at,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
}

// CreateLabelRequest identifies the share by id (owner) or by token (business).
type CreateLabelRequest struct {
	ShareID     string     `json:"share_id,omitempty"`
	ShareToken  string     `json:"share_token,omitempty"`
	Format      string     `json:"format,omitempty"`
	WindowStart *time.Time `json:"window_start,omitempty"`
	WindowEnd   *time.Time `json:"window_end,omitempty"`
}

type UpdateLabelRequest struct {
	WindowStart *time.Time `json:"window_start"`
	WindowEnd   *time.Time `json:"window_end"`
}

type LabelResponse struct {
	Label     Label  `json:"label"`
	QRCodeURL string `json:"qr_code_url"`
}

type ScanLabelRequest struct {
	CourierID string `json:"courier_id"`
}

type ScanLabelResponse struct {
	Address     Address   `json:"address"`
	Scope       string    `json:"scope"`
	Reference   string    `json:"reference_code"`
	WindowStart time.Time `json:"window_start"`
	WindowEnd   time.Time `json:"window_end"`
}

type DeliveredLabelRequest struct {
	CourierID string `json:"courier_id,omitempty"`
}

// OAuth2 types

type OAuthApp struct {
	ID           string    `json:"id"`
	BusinessID   string    `json:"business_id"`
	Name         string    `json:"name"`
	LogoURL      string    `json:"logo_url,omitempty"`
	RedirectURIs []string  `json:"redirect_uris"`
	ClientID     string    `json:"client_id"`
	Active       bool      `json:"active"`
	CreatedAt    time.Time `json:"created_at"`
}

type CreateOAuthAppRequest struct {
	Name         string   `json:"name"`
	LogoURL      string   `json:"logo_url,omitempty"`
	RedirectURIs []string `json:"redirect_uris"`
}

type CreateOAuthAppResponse struct {
	App          OAuthApp `json:"app"`
	ClientSecret string   `json:"client_secret"`
}

type AuthorizationCode struct {
	ID          string     `json:"id"`
	Code        string     `json:"code"`
	ClientID    string     `json:"client_id"`
	BusinessID  string     `json:"business_id"`
	UserID      string     `json:"user_id"`
	AddressID   string     `json:"address_id"`
	Scope       ShareScope `json:"scope"`
	RedirectURI string     `json:"redirect_uri"`
	State       string     `json:"state"`
	ExpiresAt   time.Time  `json:"expires_at"`
	Used        bool       `json:"used"`
	CreatedAt   time.Time  `json:"created_at"`
}

type AuthorizeRequest struct {
	ClientID    string `json:"client_id"`
	RedirectURI string `json:"redirect_uri"`
	Scope       string `json:"scope"`
	State       string `json:"state"`
}

type ConsentRequest struct {
	ClientID    string `json:"client_id"`
	RedirectURI string `json:"redirect_uri"`
	Scope       string `json:"scope"`
	State       string `json:"state"`
	AddressID   string `json:"address_id"`
}

type TokenExchangeRequest struct {
	GrantType    string `json:"grant_type"`
	Code         string `json:"code"`
	ClientID     string `json:"client_id"`
	ClientSecret string `json:"client_secret"`
	RedirectURI  string `json:"redirect_uri"`
}

type TokenExchangeResponse struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	ExpiresIn   int    `json:"expires_in"`
	Scope       string `json:"scope"`
	ShareToken  string `json:"share_token"`
}

type ConsentPageData struct {
	App       OAuthApp  `json:"app"`
	Addresses []Address `json:"addresses"`
	Scope     string    `json:"scope"`
	State     string    `json:"state"`
}

// Address requests

// AddressRequest is a collector's request for addresses. Everyone who answers
// its link issues a pass that only the collector can read.
type AddressRequest struct {
	ID        string     `json:"id"`
	UserID    string     `json:"user_id"`
	Token     string     `json:"token"`
	Title     string     `json:"title"`
	Note      string     `json:"note,omitempty"`
	Scope     ShareScope `json:"scope"`
	ClosesAt  *time.Time `json:"closes_at,omitempty"`
	ClosedAt  *time.Time `json:"closed_at,omitempty"`
	Open      bool       `json:"open"`
	CreatedAt time.Time  `json:"created_at"`
	// Answer counts, filled in by the list and detail endpoints.
	Answers   int `json:"answers"`
	Unread    int `json:"unread"`
	Changed   int `json:"changed"`
	Withdrawn int `json:"withdrawn"`
}

type CreateAddressRequestRequest struct {
	Title    string     `json:"title"`
	Note     string     `json:"note,omitempty"`
	Scope    ShareScope `json:"scope,omitempty"`
	ClosesAt *time.Time `json:"closes_at,omitempty"`
}

// States of one answer, as the collector sees it.
const (
	AnswerNew       = "new"       // never read
	AnswerRead      = "read"      // read, and unchanged since
	AnswerChanged   = "changed"   // the address changed after the last read
	AnswerWithdrawn = "withdrawn" // revoked or expired: cannot be read
)

// RequestAnswer is one person's answer in the collector's list. It carries no
// address: reading one is a separate, logged call.
type RequestAnswer struct {
	ShareID    string     `json:"share_id"`
	Name       string     `json:"name"`
	State      string     `json:"state"`
	AnsweredAt time.Time  `json:"answered_at"`
	LastReadAt *time.Time `json:"last_read_at,omitempty"`
}

type AddressRequestDetail struct {
	Request AddressRequest  `json:"request"`
	Answers []RequestAnswer `json:"answers"`
}

// RequestLink is what anyone holding a request link may see before answering.
type RequestLink struct {
	ID             string     `json:"id"`
	Title          string     `json:"title"`
	Note           string     `json:"note,omitempty"`
	Scope          ShareScope `json:"scope"`
	RequesterName  string     `json:"requester_name"`
	RequesterEmail string     `json:"requester_email"` // masked
	ClosesAt       *time.Time `json:"closes_at,omitempty"`
	Open           bool       `json:"open"`
}

type AnswerRequestRequest struct {
	AddressID string `json:"address_id"`
}

// AnswerAddress is one answer read by the collector.
type AnswerAddress struct {
	ShareID string  `json:"share_id"`
	Name    string  `json:"name"`
	Scope   string  `json:"scope"`
	Address Address `json:"address"`
}
