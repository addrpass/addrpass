package service

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

var (
	ErrDelegationNotFound = errors.New("delegation not found")
	ErrDelegationExpired  = errors.New("delegation has expired")
	ErrDelegationRevoked  = errors.New("delegation has been revoked")
	ErrDelegationMaxHits  = errors.New("delegation max accesses reached")
	ErrNotDelegated       = errors.New("business is not delegated for this share")
	ErrCannotDelegateUp   = errors.New("cannot delegate higher scope than you have")
	ErrInvalidScope       = errors.New("invalid scope")
	// A scan grant is only meaningful when the token alone reveals nothing, i.e.
	// when the share requires business authentication.
	ErrScanNeedsAuthenticatedShare = errors.New("scan_scope requires a share with access_type \"authenticated\"")
)

const delegationColumns = `id, share_id, COALESCE(from_business_id::text, ''), to_business_id, scope,
	COALESCE(scan_scope, ''), expires_at, max_accesses, access_count, active, note, created_at`

func scanDelegation(row pgx.Row, d *model.Delegation) error {
	return row.Scan(&d.ID, &d.ShareID, &d.FromBusinessID, &d.ToBusinessID, &d.Scope, &d.ScanScope,
		&d.ExpiresAt, &d.MaxAccesses, &d.AccessCount, &d.Active, &d.Note, &d.CreatedAt)
}

// delegationListQuery selects delegations together with the names of the
// businesses on both ends, for the list endpoints.
const delegationListQuery = `SELECT d.id, d.share_id, COALESCE(d.from_business_id::text, ''), d.to_business_id, d.scope,
	COALESCE(d.scan_scope, ''), d.expires_at, d.max_accesses, d.access_count, d.active, d.note, d.created_at,
	tb.name, COALESCE(fb.name, '')
	FROM delegations d
	JOIN businesses tb ON tb.id = d.to_business_id
	LEFT JOIN businesses fb ON fb.id = d.from_business_id`

func (s *DelegationService) list(ctx context.Context, where string, arg string) ([]model.Delegation, error) {
	rows, err := s.db.Query(ctx,
		delegationListQuery+` WHERE `+where+` ORDER BY d.created_at DESC, d.id DESC`, arg)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	delegations := []model.Delegation{}
	for rows.Next() {
		var d model.Delegation
		if err := rows.Scan(&d.ID, &d.ShareID, &d.FromBusinessID, &d.ToBusinessID, &d.Scope, &d.ScanScope,
			&d.ExpiresAt, &d.MaxAccesses, &d.AccessCount, &d.Active, &d.Note, &d.CreatedAt,
			&d.ToBusinessName, &d.FromBusinessName); err != nil {
			return nil, err
		}
		delegations = append(delegations, d)
	}
	return delegations, rows.Err()
}

type DelegationService struct {
	db *pgxpool.Pool
}

func NewDelegationService(db *pgxpool.Pool) *DelegationService {
	return &DelegationService{db: db}
}

// CreateByUser creates a delegation from the share owner to a business.
// The user must own the share.
func (s *DelegationService) CreateByUser(ctx context.Context, userID string, req model.CreateDelegationRequest) (*model.Delegation, error) {
	st, err := s.findShare(ctx, req)
	if err != nil {
		return nil, err
	}
	if st.OwnerID != userID {
		return nil, ErrShareNotFound
	}
	if err := st.live(time.Now()); err != nil {
		return nil, ErrShareNotFound
	}
	// The owner can hand out anything up to the share's own scope.
	return s.create(ctx, st, "", grant{Scope: st.Scope, ScanScope: st.Scope}, req)
}

// CreateByBusiness creates a sub-delegation from one business to another
// (e.g. a retailer handing a parcel to a carrier). The delegating business
// must hold a valid grant itself and can never pass on more than it has.
func (s *DelegationService) CreateByBusiness(ctx context.Context, from *token.Business, req model.CreateDelegationRequest) (*model.Delegation, error) {
	st, err := s.findShare(ctx, req)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	if err := st.live(now); err != nil {
		return nil, err
	}
	g, err := grantFor(ctx, s.db, st, from, now, false)
	if err != nil {
		return nil, err
	}
	return s.create(ctx, st, from.ID, *g, req)
}

func (s *DelegationService) findShare(ctx context.Context, req model.CreateDelegationRequest) (*shareState, error) {
	if req.ShareID != "" {
		return loadShare(ctx, s.db, "id", req.ShareID, false)
	}
	return loadShare(ctx, s.db, "token", req.ShareToken, false)
}

// create validates the requested scopes against what the delegator holds and inserts the row.
func (s *DelegationService) create(ctx context.Context, st *shareState, fromBizID string, held grant, req model.CreateDelegationRequest) (*model.Delegation, error) {
	scope := req.Scope
	if scope == "" {
		scope = held.Scope
	}
	if !validScope(scope) {
		return nil, ErrInvalidScope
	}
	if scopeLevel[scope] > scopeLevel[held.Scope] {
		return nil, ErrCannotDelegateUp
	}

	if req.ScanScope != "" {
		if !validScope(req.ScanScope) {
			return nil, ErrInvalidScope
		}
		if held.ScanScope == "" || scopeLevel[req.ScanScope] > scopeLevel[held.ScanScope] {
			return nil, ErrCannotDelegateUp
		}
		if st.AccessType != model.ShareAccessAuthenticated {
			return nil, ErrScanNeedsAuthenticatedShare
		}
	}

	var exists bool
	err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM businesses WHERE id = $1)`, req.ToBusinessID).Scan(&exists)
	if err != nil && !isInvalidInput(err) {
		return nil, err
	}
	if !exists {
		return nil, ErrBusinessNotFound
	}

	var d model.Delegation
	err = scanDelegation(s.db.QueryRow(ctx,
		`INSERT INTO delegations (share_id, from_business_id, to_business_id, scope, scan_scope, expires_at, max_accesses, note)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		 RETURNING `+delegationColumns,
		st.ID, nilIfEmpty(fromBizID), req.ToBusinessID, scope, nilIfEmpty(string(req.ScanScope)),
		req.ExpiresAt, req.MaxAccesses, req.Note,
	), &d)
	if err != nil {
		return nil, err
	}
	return &d, nil
}

// ListForShare lists all delegations for a share (owner view).
func (s *DelegationService) ListForShare(ctx context.Context, userID, shareID string) ([]model.Delegation, error) {
	// Verify ownership
	var count int
	err := s.db.QueryRow(ctx, `SELECT COUNT(*) FROM shares WHERE id = $1 AND user_id = $2`, shareID, userID).Scan(&count)
	if err != nil || count == 0 {
		return nil, ErrShareNotFound
	}

	return s.list(ctx, `d.share_id = $1`, shareID)
}

// ListForBusiness lists the grants a business has received: the delegations
// made to it, newest first. The user must own the business. A delegation
// carries the share's id but neither its token nor any address data.
func (s *DelegationService) ListForBusiness(ctx context.Context, userID, businessID string) ([]model.Delegation, error) {
	if err := ownsBusiness(ctx, s.db, userID, businessID); err != nil {
		return nil, err
	}
	return s.list(ctx, `d.to_business_id = $1`, businessID)
}

// Revoke deactivates a delegation. Only the share owner can do this.
func (s *DelegationService) Revoke(ctx context.Context, userID, delegationID string) error {
	result, err := s.db.Exec(ctx,
		`UPDATE delegations SET active = FALSE
		 WHERE id = $1 AND share_id IN (SELECT id FROM shares WHERE user_id = $2)`,
		delegationID, userID,
	)
	if err != nil {
		if isInvalidInput(err) {
			return ErrDelegationNotFound
		}
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrDelegationNotFound
	}
	return nil
}
