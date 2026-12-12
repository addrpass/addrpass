package service

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

var (
	ErrLabelNotFound    = errors.New("label not found")
	ErrNotLabelBusiness = errors.New("label belongs to a different business")
	ErrLabelDelivered   = errors.New("label has already been delivered")
	ErrScanNotGranted   = errors.New("scanning is not granted to this business")
	ErrWindowNotSet     = errors.New("delivery window is not set")
	ErrWindowNotOpen    = errors.New("delivery window has not opened yet")
	ErrWindowClosed     = errors.New("delivery window has closed")
	ErrInvalidWindow    = errors.New("invalid delivery window")
	ErrCourierRequired  = errors.New("courier_id is required")
)

// MaxDeliveryWindow bounds how long a carrier can keep the full address
// reachable through scans; a "window" of months would defeat its purpose.
const MaxDeliveryWindow = 72 * time.Hour

const maxCourierIDLength = 128

// scanRefusals maps every reason a scan can be refused to the stable code
// written to the access log (and shown to the owner).
var scanRefusals = []struct {
	err    error
	reason string
}{
	{ErrNotLabelBusiness, "wrong_business"},
	{ErrLabelDelivered, "already_delivered"},
	{ErrShareRevoked, "share_revoked"},
	{ErrShareExpired, "share_expired"},
	{ErrMaxAccesses, "max_accesses_reached"},
	{ErrNotDelegated, "not_delegated"},
	{ErrDelegationExpired, "delegation_expired"},
	{ErrDelegationMaxHits, "delegation_max_accesses_reached"},
	{ErrScanNotGranted, "scan_not_granted"},
	{ErrWindowNotSet, "window_not_set"},
	{ErrWindowNotOpen, "window_not_open"},
	{ErrWindowClosed, "window_closed"},
	{ErrResolutionLimit, "resolution_limit_reached"},
}

func scanRefusalReason(err error) (string, bool) {
	for _, r := range scanRefusals {
		if errors.Is(err, r.err) {
			return r.reason, true
		}
	}
	return "", false
}

const labelColumns = `id, share_id, COALESCE(business_id::text, ''), reference_code, zone_code, format,
	window_start, window_end, delivered_at, created_at`

func scanLabel(row pgx.Row, l *model.Label) error {
	return row.Scan(&l.ID, &l.ShareID, &l.BusinessID, &l.ReferenceCode, &l.ZoneCode, &l.Format,
		&l.WindowStart, &l.WindowEnd, &l.DeliveredAt, &l.CreatedAt)
}

type LabelService struct {
	db    *pgxpool.Pool
	vault *AddressVault
}

func NewLabelService(db *pgxpool.Pool, vault *AddressVault) *LabelService {
	return &LabelService{db: db, vault: vault}
}

// CreateLabelInput says who is creating the label: the share owner (UserID)
// or a business that holds a grant on the share (Business).
type CreateLabelInput struct {
	UserID   string
	Business *token.Business
	Request  model.CreateLabelRequest
}

// Create generates a privacy-preserving shipping label for a share.
// The label carries a reference code and a zone code (derived from the
// address) but no personal data. A carrier creating it sets the delivery
// window during which its couriers may scan the label.
func (s *LabelService) Create(ctx context.Context, in CreateLabelInput) (*model.Label, error) {
	now := time.Now()
	req := in.Request

	var st *shareState
	var err error
	if req.ShareID != "" {
		st, err = loadShare(ctx, s.db, "id", req.ShareID, false)
	} else {
		st, err = loadShare(ctx, s.db, "token", req.ShareToken, false)
	}
	if err != nil {
		return nil, err
	}

	businessID := ""
	if in.Business != nil {
		if err := st.live(now); err != nil {
			return nil, err
		}
		g, err := grantFor(ctx, s.db, st, in.Business, now, false)
		if err != nil {
			return nil, err
		}
		// The zone code reveals city and postal prefix.
		if scopeLevel[g.Scope] < scopeLevel[model.ScopeZone] && scopeLevel[g.ScanScope] < scopeLevel[model.ScopeZone] {
			return nil, ErrScopeExceeded
		}
		businessID = in.Business.ID
	} else {
		if in.UserID == "" || st.OwnerID != in.UserID {
			return nil, ErrShareNotFound
		}
		if err := st.live(now); err != nil {
			return nil, err
		}
	}

	if req.WindowStart != nil || req.WindowEnd != nil {
		if businessID == "" {
			// Only the carrier that will scan the label sets its window.
			return nil, ErrInvalidWindow
		}
		if err := validateWindow(req.WindowStart, req.WindowEnd, now); err != nil {
			return nil, err
		}
	}

	addr, err := s.vault.load(ctx, s.db, st.AddressID)
	if err != nil {
		return nil, err
	}
	zoneCode := generateZoneCode(addr.Country, addr.City, addr.PostCode)

	refCode, err := generateReferenceCode()
	if err != nil {
		return nil, err
	}

	var label model.Label
	err = scanLabel(s.db.QueryRow(ctx,
		`INSERT INTO labels (share_id, business_id, reference_code, zone_code, window_start, window_end)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING `+labelColumns,
		st.ID, nilIfEmpty(businessID), refCode, zoneCode, req.WindowStart, req.WindowEnd,
	), &label)
	if err != nil {
		return nil, err
	}
	return &label, nil
}

// ListForBusiness returns the labels created by a business the user owns,
// newest first.
func (s *LabelService) ListForBusiness(ctx context.Context, userID, businessID string, limit int) ([]model.Label, error) {
	if err := ownsBusiness(ctx, s.db, userID, businessID); err != nil {
		return nil, err
	}

	rows, err := s.db.Query(ctx,
		`SELECT `+labelColumns+` FROM labels WHERE business_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
		businessID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	labels := []model.Label{}
	for rows.Next() {
		var l model.Label
		if err := scanLabel(rows, &l); err != nil {
			return nil, err
		}
		labels = append(labels, l)
	}
	return labels, rows.Err()
}

// validateWindow checks a delivery window: both ends set, in order, not
// already over, and no longer than MaxDeliveryWindow.
func validateWindow(start, end *time.Time, now time.Time) error {
	if start == nil || end == nil {
		return fmt.Errorf("%w: window_start and window_end are both required", ErrInvalidWindow)
	}
	if !start.Before(*end) {
		return fmt.Errorf("%w: window_start must be before window_end", ErrInvalidWindow)
	}
	if !end.After(now) {
		return fmt.Errorf("%w: window_end is in the past", ErrInvalidWindow)
	}
	if end.Sub(*start) > MaxDeliveryWindow {
		return fmt.Errorf("%w: window may not be longer than %s", ErrInvalidWindow, MaxDeliveryWindow)
	}
	return nil
}

// GetByReference looks up a label by its reference code.
func (s *LabelService) GetByReference(ctx context.Context, refCode string) (*model.Label, error) {
	var label model.Label
	err := scanLabel(s.db.QueryRow(ctx,
		`SELECT `+labelColumns+` FROM labels WHERE reference_code = $1`, refCode,
	), &label)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLabelNotFound
		}
		return nil, err
	}
	return &label, nil
}

// lockLabel re-reads a label inside a transaction that already holds the
// share's row lock, so its window and delivered marker cannot change underneath.
func lockLabel(ctx context.Context, tx pgx.Tx, labelID string) (*model.Label, error) {
	var label model.Label
	err := scanLabel(tx.QueryRow(ctx,
		`SELECT `+labelColumns+` FROM labels WHERE id = $1 FOR UPDATE`, labelID,
	), &label)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLabelNotFound
		}
		return nil, err
	}
	return &label, nil
}

// SetWindow sets or moves the delivery window. Only the business that created
// the label can do this, and not after delivery.
func (s *LabelService) SetWindow(ctx context.Context, b *token.Business, refCode string, req model.UpdateLabelRequest) (*model.Label, error) {
	label, err := s.GetByReference(ctx, refCode)
	if err != nil {
		return nil, err
	}
	if label.BusinessID == "" || label.BusinessID != b.ID {
		return nil, ErrNotLabelBusiness
	}
	if label.DeliveredAt != nil {
		return nil, ErrLabelDelivered
	}
	if err := validateWindow(req.WindowStart, req.WindowEnd, time.Now()); err != nil {
		return nil, err
	}

	var updated model.Label
	err = scanLabel(s.db.QueryRow(ctx,
		`UPDATE labels SET window_start = $3, window_end = $4
		 WHERE id = $1 AND business_id = $2 AND delivered_at IS NULL
		 RETURNING `+labelColumns,
		label.ID, b.ID, req.WindowStart, req.WindowEnd,
	), &updated)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrLabelDelivered
		}
		return nil, err
	}
	return &updated, nil
}

// ScanInput is one courier scan of a label.
type ScanInput struct {
	Reference string
	Business  *token.Business
	CourierID string
	IP        string
	UserAgent string
}

// ScanResult is returned for every scan of an existing label. On a refused
// scan only the audit fields (ShareID, OwnerID, Reason) are set.
type ScanResult struct {
	Address     model.Address
	Scope       model.ShareScope
	Label       model.Label
	ShareID     string
	OwnerID     string
	Reason      string
	WindowStart time.Time
	WindowEnd   time.Time
}

// Scan reveals the delivery address to the carrier's courier, and only then:
// the caller must be the business the label belongs to, hold a live grant
// that includes scanning, the share must be live, the label not delivered,
// and now must fall inside the label's delivery window.
//
// Every scan of an existing label is written to the share's access log with
// the business, the courier id and the outcome. An allowed scan counts as a
// resolution exactly like a token resolve (plan quota, share and delegation
// access counters) in the same transaction as its log entry; a refused scan
// consumes nothing and is logged on its own.
func (s *LabelService) Scan(ctx context.Context, in ScanInput) (*ScanResult, error) {
	if in.Business == nil {
		return nil, ErrNotLabelBusiness
	}
	in.CourierID = strings.TrimSpace(in.CourierID)
	if in.CourierID == "" || len(in.CourierID) > maxCourierIDLength {
		return nil, ErrCourierRequired
	}

	label, err := s.GetByReference(ctx, in.Reference)
	if err != nil {
		return nil, err
	}

	res, err := s.scanTx(ctx, label, in)
	if err == nil {
		return res, nil
	}
	reason, refused := scanRefusalReason(err)
	if !refused {
		return nil, err
	}

	var ownerID string
	if qErr := s.db.QueryRow(ctx, `SELECT user_id FROM shares WHERE id = $1`, label.ShareID).Scan(&ownerID); qErr != nil {
		return nil, fmt.Errorf("record refused scan: %w", qErr)
	}
	if logErr := insertAccessLog(ctx, s.db, accessLogEntry{
		ShareID: label.ShareID, Event: model.AccessEventScan, Outcome: model.OutcomeRefused, Reason: reason,
		IP: in.IP, UserAgent: in.UserAgent, BusinessID: in.Business.ID, BusinessName: in.Business.Name,
		CourierID: in.CourierID, LabelReference: label.ReferenceCode,
	}); logErr != nil {
		// Fail closed and loudly: a scan that cannot be audited is an internal error.
		return nil, fmt.Errorf("record refused scan: %w", logErr)
	}
	return &ScanResult{Label: *label, ShareID: label.ShareID, OwnerID: ownerID, Reason: reason}, err
}

func (s *LabelService) scanTx(ctx context.Context, found *model.Label, in ScanInput) (*ScanResult, error) {
	now := time.Now()

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// Lock order is always share -> label -> delegation, here and in Delivered.
	st, err := loadShare(ctx, tx, "id", found.ShareID, true)
	if err != nil {
		return nil, err
	}
	label, err := lockLabel(ctx, tx, found.ID)
	if err != nil {
		return nil, err
	}

	if label.BusinessID == "" || label.BusinessID != in.Business.ID {
		return nil, ErrNotLabelBusiness
	}
	if label.DeliveredAt != nil {
		return nil, ErrLabelDelivered
	}
	if err := st.usable(now); err != nil {
		return nil, err
	}
	g, err := grantFor(ctx, tx, st, in.Business, now, true)
	if err != nil {
		return nil, err
	}
	if g.ScanScope == "" {
		return nil, ErrScanNotGranted
	}
	if label.WindowStart == nil || label.WindowEnd == nil {
		return nil, ErrWindowNotSet
	}
	if now.Before(*label.WindowStart) {
		return nil, ErrWindowNotOpen
	}
	if !now.Before(*label.WindowEnd) {
		return nil, ErrWindowClosed
	}

	if err := consumeResolution(ctx, tx, st.OwnerID); err != nil {
		return nil, err
	}
	if err := countAccess(ctx, tx, st.ID, g.DelegationID); err != nil {
		return nil, err
	}
	if err := insertAccessLog(ctx, tx, accessLogEntry{
		ShareID: st.ID, Event: model.AccessEventScan, Outcome: model.OutcomeAllowed,
		IP: in.IP, UserAgent: in.UserAgent, BusinessID: in.Business.ID, BusinessName: in.Business.Name,
		CourierID: in.CourierID, LabelReference: label.ReferenceCode,
	}); err != nil {
		return nil, err
	}

	addr, err := s.vault.load(ctx, tx, st.AddressID)
	if err != nil {
		return nil, err
	}
	if addr.UserID != st.OwnerID {
		return nil, ErrAddressNotFound
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &ScanResult{
		Address:     applyScopeToAddress(*addr, g.ScanScope),
		Scope:       g.ScanScope,
		Label:       *label,
		ShareID:     st.ID,
		OwnerID:     st.OwnerID,
		WindowStart: *label.WindowStart,
		WindowEnd:   *label.WindowEnd,
	}, nil
}

// DeliveredInput marks a label delivered.
type DeliveredInput struct {
	Reference string
	Business  *token.Business
	CourierID string
	IP        string
	UserAgent string
}

type DeliveredResult struct {
	Label   model.Label
	ShareID string
	OwnerID string
	// AlreadyDelivered is true when the label had been marked before; the call
	// is then a no-op (no new log entry, no webhook).
	AlreadyDelivered bool
}

// Delivered marks the label delivered and expires the underlying share, which
// ends everything that hangs off it at once: the retailer's token, every
// delegation (including the carrier's) and any further scan.
func (s *LabelService) Delivered(ctx context.Context, in DeliveredInput) (*DeliveredResult, error) {
	if in.Business == nil {
		return nil, ErrNotLabelBusiness
	}
	in.CourierID = strings.TrimSpace(in.CourierID)
	if len(in.CourierID) > maxCourierIDLength {
		return nil, ErrCourierRequired
	}
	found, err := s.GetByReference(ctx, in.Reference)
	if err != nil {
		return nil, err
	}
	now := time.Now()

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	st, err := loadShare(ctx, tx, "id", found.ShareID, true)
	if err != nil {
		return nil, err
	}
	label, err := lockLabel(ctx, tx, found.ID)
	if err != nil {
		return nil, err
	}
	if label.BusinessID == "" || label.BusinessID != in.Business.ID {
		return nil, ErrNotLabelBusiness
	}
	if label.DeliveredAt != nil {
		return &DeliveredResult{Label: *label, ShareID: st.ID, OwnerID: st.OwnerID, AlreadyDelivered: true}, nil
	}
	// While the share is live, only a business that still holds a grant may
	// end it. (If it is already revoked or expired there is nothing to protect.)
	if st.live(now) == nil {
		if _, err := grantFor(ctx, tx, st, in.Business, now, false); err != nil {
			return nil, err
		}
	}

	if err := scanLabel(tx.QueryRow(ctx,
		`UPDATE labels SET delivered_at = $2 WHERE id = $1 RETURNING `+labelColumns, label.ID, now,
	), label); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE shares SET expires_at = $2 WHERE id = $1 AND (expires_at IS NULL OR expires_at > $2)`,
		st.ID, now,
	); err != nil {
		return nil, err
	}
	if err := insertAccessLog(ctx, tx, accessLogEntry{
		ShareID: st.ID, Event: model.AccessEventDelivered, Outcome: model.OutcomeAllowed,
		IP: in.IP, UserAgent: in.UserAgent, BusinessID: in.Business.ID, BusinessName: in.Business.Name,
		CourierID: in.CourierID, LabelReference: label.ReferenceCode,
	}); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &DeliveredResult{Label: *label, ShareID: st.ID, OwnerID: st.OwnerID}, nil
}

// generateReferenceCode creates a human-readable reference like "AP-7X3K-9M2P"
func generateReferenceCode() (string, error) {
	const charset = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // no I, O, 0, 1 to avoid confusion
	parts := make([]string, 2)
	for i := range parts {
		seg := make([]byte, 4)
		for j := range seg {
			n, err := rand.Int(rand.Reader, big.NewInt(int64(len(charset))))
			if err != nil {
				return "", err
			}
			seg[j] = charset[n.Int64()]
		}
		parts[i] = string(seg)
	}
	return fmt.Sprintf("AP-%s-%s", parts[0], parts[1]), nil
}

// generateZoneCode creates a routing zone code from country + city + postal code.
// Format: "DE-MUC-803" (country-city_abbrev-postal_prefix)
func generateZoneCode(country, city, postCode string) string {
	country = strings.ToUpper(strings.TrimSpace(country))
	cityAbbr := firstRunes(strings.ToUpper(strings.TrimSpace(city)), 3)
	postalPrefix := firstRunes(strings.TrimSpace(postCode), 3)
	return fmt.Sprintf("%s-%s-%s", country, cityAbbr, postalPrefix)
}

// firstRunes truncates by characters, not bytes, so multi-byte names stay valid UTF-8.
func firstRunes(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		r = r[:n]
	}
	return string(r)
}
