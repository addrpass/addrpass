package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

var (
	ErrShareNotFound     = errors.New("share not found")
	ErrShareExpired      = errors.New("share has expired")
	ErrShareRevoked      = errors.New("share has been revoked")
	ErrMaxAccesses       = errors.New("maximum accesses reached")
	ErrInvalidPin        = errors.New("invalid pin")
	ErrInvalidPinFormat  = errors.New("pin must be between 4 and 64 characters")
	ErrInvalidShare      = errors.New("invalid access_type or scope")
	ErrScopeExceeded     = errors.New("requested scope exceeds share scope")
	ErrShareAuthRequired = errors.New("this share requires business authentication")
)

const (
	minPinLength = 4
	maxPinLength = 64
)

// The PIN and its hash are never selected for output; only whether one is set.
const shareColumns = `id, address_id, user_id, token, access_type, scope, pin_hash <> '',
	expires_at, max_accesses, access_count, active, created_at`

func scanShare(row pgx.Row, sh *model.Share) error {
	return row.Scan(&sh.ID, &sh.AddressID, &sh.UserID, &sh.Token, &sh.AccessType, &sh.Scope, &sh.HasPin,
		&sh.ExpiresAt, &sh.MaxAccesses, &sh.AccessCount, &sh.Active, &sh.CreatedAt)
}

type ShareService struct {
	db    *pgxpool.Pool
	vault *AddressVault
}

func NewShareService(db *pgxpool.Pool, vault *AddressVault) *ShareService {
	return &ShareService{db: db, vault: vault}
}

func (s *ShareService) Create(ctx context.Context, userID string, req model.CreateShareRequest) (*model.Share, error) {
	if req.AccessType == "" {
		req.AccessType = model.ShareAccessPublic
	}
	if req.Scope == "" {
		req.Scope = model.ScopeFull
	}
	if (req.AccessType != model.ShareAccessPublic && req.AccessType != model.ShareAccessAuthenticated) || !validScope(req.Scope) {
		return nil, ErrInvalidShare
	}

	pinHash := ""
	if req.Pin != "" {
		if len(req.Pin) < minPinLength || len(req.Pin) > maxPinLength {
			return nil, ErrInvalidPinFormat
		}
		var err error
		if pinHash, err = hashPin(req.Pin); err != nil {
			return nil, err
		}
	}

	shareToken, err := generateToken()
	if err != nil {
		return nil, err
	}

	// The allowance check and the insert share a transaction that holds the
	// user row, so concurrent requests cannot slip past the plan limit.
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err := shareAllowance(ctx, tx, userID, true); err != nil {
		return nil, err
	}

	// The address must belong to the caller: a share can only ever point at
	// one of the owner's own addresses.
	var share model.Share
	err = scanShare(tx.QueryRow(ctx,
		`INSERT INTO shares (address_id, user_id, token, access_type, scope, pin_hash, expires_at, max_accesses)
		 SELECT a.id, a.user_id, $3, $4, $5, $6, $7, $8
		 FROM addresses a WHERE a.id = $1 AND a.user_id = $2
		 RETURNING `+shareColumns,
		req.AddressID, userID, shareToken, req.AccessType, req.Scope, pinHash, req.ExpiresAt, req.MaxAccesses,
	), &share)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || isInvalidInput(err) {
			return nil, ErrAddressNotFound
		}
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &share, nil
}

func (s *ShareService) List(ctx context.Context, userID string) ([]model.Share, error) {
	rows, err := s.db.Query(ctx,
		`SELECT `+shareColumns+`,
		        COALESCE(request_id::text, ''),
		        COALESCE((SELECT title FROM address_requests WHERE id = shares.request_id), ''),
		        COALESCE((SELECT name FROM users WHERE id = shares.grantee_user_id), '')
		 FROM shares WHERE user_id = $1 ORDER BY created_at DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	shares := []model.Share{}
	for rows.Next() {
		var sh model.Share
		if err := rows.Scan(&sh.ID, &sh.AddressID, &sh.UserID, &sh.Token, &sh.AccessType, &sh.Scope, &sh.HasPin,
			&sh.ExpiresAt, &sh.MaxAccesses, &sh.AccessCount, &sh.Active, &sh.CreatedAt,
			&sh.RequestID, &sh.RequestTitle, &sh.HeldBy); err != nil {
			return nil, err
		}
		shares = append(shares, sh)
	}
	return shares, rows.Err()
}

func (s *ShareService) Revoke(ctx context.Context, userID, shareID string) error {
	result, err := s.db.Exec(ctx,
		`UPDATE shares SET active = FALSE WHERE id = $1 AND user_id = $2`,
		shareID, userID,
	)
	if err != nil {
		if isInvalidInput(err) {
			return ErrShareNotFound
		}
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrShareNotFound
	}
	return nil
}

func (s *ShareService) Delete(ctx context.Context, userID, shareID string) error {
	result, err := s.db.Exec(ctx,
		`DELETE FROM shares WHERE id = $1 AND user_id = $2`,
		shareID, userID,
	)
	if err != nil {
		if isInvalidInput(err) {
			return ErrShareNotFound
		}
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrShareNotFound
	}
	return nil
}

// ResolveRequest describes one attempt to resolve a share token.
type ResolveRequest struct {
	Token     string
	Pin       string
	IP        string
	UserAgent string
	// Business is set when the caller presented a valid business token.
	Business *token.Business
}

// ResolveResult contains the resolved address, share metadata, and owner info for webhook dispatch.
type ResolveResult struct {
	Address model.Address
	ShareID string
	OwnerID string
	Scope   model.ShareScope
	Token   string
}

// Resolve validates the share token and returns the address narrowed to what
// the caller may see.
//
//   - A business with a delegation gets the delegation's scope (never more than
//     the share's). A carrier delegated "zone" therefore only ever sees the zone
//     here; the street address is reachable for it solely through a label scan
//     inside the delivery window.
//   - "authenticated" shares resolve only for a business that holds a grant.
//   - "public" shares resolve for anyone holding the token, at the share's scope.
//
// The validity checks, the monthly quota, both access counters and the access
// log entry happen in one transaction under a row lock on the share: either
// the access is fully counted and logged, or nothing is consumed.
func (s *ShareService) Resolve(ctx context.Context, req ResolveRequest) (*ResolveResult, error) {
	now := time.Now()

	// Cheap pre-checks and the PIN comparison run before the transaction so the
	// (deliberately slow) bcrypt check never holds a row lock.
	pre, err := loadShare(ctx, s.db, "token", req.Token, false)
	if err != nil {
		return nil, err
	}
	if err := pre.usable(now); err != nil {
		return nil, err
	}
	if pre.PinHash != "" && !verifyPin(pre.PinHash, req.Pin) {
		return nil, ErrInvalidPin
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	st, err := loadShare(ctx, tx, "id", pre.ID, true)
	if err != nil {
		return nil, err
	}
	if err := st.usable(now); err != nil {
		return nil, err
	}

	scope := st.Scope
	delegationID := ""
	g, grantErr := grantFor(ctx, tx, st, req.Business, now, true)
	switch {
	case grantErr == nil:
		scope, delegationID = g.Scope, g.DelegationID
	case st.AccessType == model.ShareAccessPublic && isGrantRefusal(grantErr):
		// Public shares are bearer tokens: no grant needed.
	case req.Business == nil:
		return nil, ErrShareAuthRequired
	default:
		return nil, grantErr
	}

	// Quota first: a request refused for the plan limit consumes nothing.
	if err := consumeResolution(ctx, tx, st.OwnerID); err != nil {
		return nil, err
	}
	if err := countAccess(ctx, tx, st.ID, delegationID); err != nil {
		return nil, err
	}
	bizID, bizName := businessIdentity(req.Business)
	if err := insertAccessLog(ctx, tx, accessLogEntry{
		ShareID: st.ID, Event: model.AccessEventResolve, Outcome: model.OutcomeAllowed,
		IP: req.IP, UserAgent: req.UserAgent, BusinessID: bizID, BusinessName: bizName,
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

	return &ResolveResult{
		Address: applyScopeToAddress(*addr, scope),
		ShareID: st.ID,
		OwnerID: st.OwnerID,
		Scope:   scope,
		Token:   st.Token,
	}, nil
}

func isGrantRefusal(err error) bool {
	return errors.Is(err, ErrNotDelegated) || errors.Is(err, ErrDelegationExpired) || errors.Is(err, ErrDelegationMaxHits)
}

// applyScopeToAddress filters address fields based on scope level.
func applyScopeToAddress(addr model.Address, scope model.ShareScope) model.Address {
	switch scope {
	case model.ScopeFull:
		return addr
	case model.ScopeDelivery:
		// Everything a courier needs to hand the parcel over, but no phone.
		return model.Address{
			ID:        addr.ID,
			UserID:    addr.UserID,
			Label:     addr.Label,
			Recipient: addr.Recipient,
			Line1:     addr.Line1,
			Line2:     addr.Line2,
			City:      addr.City,
			State:     addr.State,
			PostCode:  addr.PostCode,
			Country:   addr.Country,
			CreatedAt: addr.CreatedAt,
			UpdatedAt: addr.UpdatedAt,
		}
	case model.ScopeZone:
		// City + postal code + country (for sorting/routing)
		return model.Address{
			ID:       addr.ID,
			City:     addr.City,
			State:    addr.State,
			PostCode: addr.PostCode,
			Country:  addr.Country,
		}
	default:
		// ScopeVerify and anything unrecognised: confirm existence only.
		return model.Address{
			ID:      addr.ID,
			Country: addr.Country,
		}
	}
}

// GetAccessLogs returns the owner's audit trail for a share: token
// resolutions, courier scans (allowed and refused) and the delivery marker.
func (s *ShareService) GetAccessLogs(ctx context.Context, userID, shareID string) ([]model.AccessLog, error) {
	var count int
	err := s.db.QueryRow(ctx, `SELECT COUNT(*) FROM shares WHERE id = $1 AND user_id = $2`, shareID, userID).Scan(&count)
	if err != nil {
		if isInvalidInput(err) {
			return nil, ErrShareNotFound
		}
		return nil, err
	}
	if count == 0 {
		return nil, ErrShareNotFound
	}

	rows, err := s.db.Query(ctx,
		`SELECT id, share_id, event, outcome, reason, ip, user_agent, country,
		        COALESCE(business_id::text, ''), COALESCE(business_name, ''), reader_name, courier_id, label_reference, access_at
		 FROM access_logs WHERE share_id = $1 ORDER BY access_at DESC, id DESC LIMIT 100`,
		shareID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	logs := []model.AccessLog{}
	for rows.Next() {
		var l model.AccessLog
		if err := rows.Scan(&l.ID, &l.ShareID, &l.Event, &l.Outcome, &l.Reason, &l.IP, &l.UserAgent, &l.Country,
			&l.BusinessID, &l.BusinessName, &l.ReaderName, &l.CourierID, &l.LabelReference, &l.AccessAt); err != nil {
			return nil, err
		}
		logs = append(logs, l)
	}
	return logs, rows.Err()
}

// ListActivity returns the newest access log entries across every share the
// user owns, each with the address its share points at.
func (s *ShareService) ListActivity(ctx context.Context, userID string, limit int) ([]model.ActivityEntry, error) {
	rows, err := s.db.Query(ctx,
		`SELECT al.id, al.share_id, al.event, al.outcome, al.reason, al.ip, al.user_agent, al.country,
		        COALESCE(al.business_id::text, ''), COALESCE(al.business_name, ''), al.reader_name, al.courier_id, al.label_reference,
		        al.access_at, sh.address_id
		 FROM access_logs al JOIN shares sh ON sh.id = al.share_id
		 WHERE sh.user_id = $1
		 ORDER BY al.access_at DESC, al.id DESC LIMIT $2`,
		userID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := []model.ActivityEntry{}
	for rows.Next() {
		var e model.ActivityEntry
		if err := rows.Scan(&e.ID, &e.ShareID, &e.Event, &e.Outcome, &e.Reason, &e.IP, &e.UserAgent, &e.Country,
			&e.BusinessID, &e.BusinessName, &e.ReaderName, &e.CourierID, &e.LabelReference, &e.AccessAt, &e.AddressID); err != nil {
			return nil, err
		}
		entries = append(entries, e)
	}
	return entries, rows.Err()
}

func generateToken() (string, error) {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(b), nil
}
