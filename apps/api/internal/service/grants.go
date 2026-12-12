package service

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

// Scope hierarchy: full > delivery > zone > verify
var scopeLevel = map[model.ShareScope]int{
	model.ScopeFull:     4,
	model.ScopeDelivery: 3,
	model.ScopeZone:     2,
	model.ScopeVerify:   1,
}

func validScope(s model.ShareScope) bool { return scopeLevel[s] > 0 }

// narrower returns whichever of the two scopes exposes less.
func narrower(a, b model.ShareScope) model.ShareScope {
	if scopeLevel[a] <= scopeLevel[b] {
		return a
	}
	return b
}

// tokenScopeCap is the widest scope a business token may exercise, taken from
// the scopes of the API key (or OAuth grant) it was issued for.
func tokenScopeCap(b *token.Business) model.ShareScope {
	if b == nil || len(b.Scopes) == 0 {
		return model.ScopeFull
	}
	widest := model.ScopeVerify
	for _, s := range b.Scopes {
		if sc := model.ShareScope(s); scopeLevel[sc] > scopeLevel[widest] {
			widest = sc
		}
	}
	return widest
}

// shareState is the part of a share that access decisions depend on.
type shareState struct {
	ID          string
	AddressID   string
	OwnerID     string
	Token       string
	AccessType  model.ShareAccess
	Scope       model.ShareScope
	PinHash     string
	Active      bool
	ExpiresAt   *time.Time
	MaxAccesses *int
	AccessCount int
	DelegatedTo string
}

const shareStateColumns = `id, address_id, user_id, token, access_type, scope, pin_hash, active,
	expires_at, max_accesses, access_count, COALESCE(delegated_to_business_id::text, '')`

// loadShare reads a share by "id" or "token". With lock it takes a row lock
// (FOR UPDATE) so the checks and the counters that follow are atomic.
func loadShare(ctx context.Context, q querier, column, value string, lock bool) (*shareState, error) {
	if column != "id" && column != "token" {
		return nil, errors.New("loadShare: unsupported lookup column")
	}
	query := `SELECT ` + shareStateColumns + ` FROM shares WHERE ` + column + ` = $1`
	if lock {
		query += ` FOR UPDATE`
	}
	var st shareState
	err := q.QueryRow(ctx, query, value).Scan(
		&st.ID, &st.AddressID, &st.OwnerID, &st.Token, &st.AccessType, &st.Scope, &st.PinHash, &st.Active,
		&st.ExpiresAt, &st.MaxAccesses, &st.AccessCount, &st.DelegatedTo,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || isInvalidInput(err) {
			return nil, ErrShareNotFound
		}
		return nil, err
	}
	return &st, nil
}

// live reports whether the share is neither revoked nor expired.
func (st *shareState) live(now time.Time) error {
	if !st.Active {
		return ErrShareRevoked
	}
	if st.ExpiresAt != nil && !now.Before(*st.ExpiresAt) {
		return ErrShareExpired
	}
	return nil
}

// usable is live plus "has accesses left".
func (st *shareState) usable(now time.Time) error {
	if err := st.live(now); err != nil {
		return err
	}
	if st.MaxAccesses != nil && st.AccessCount >= *st.MaxAccesses {
		return ErrMaxAccesses
	}
	return nil
}

// grant is what a business is allowed to do with a share.
type grant struct {
	// Scope is what normal token resolution returns to the business.
	Scope model.ShareScope
	// ScanScope is what a courier scan inside the delivery window returns
	// ("" when scanning was not granted).
	ScanScope model.ShareScope
	// DelegationID is set when the grant comes from a delegation row.
	DelegationID string
}

// grantFor works out a business's standing on a share: its most recent active
// delegation, or failing that being the business the owner shared the token
// with directly (shares.delegated_to_business_id). Scopes never exceed the
// share's own scope or the scopes of the caller's token. With lock the
// delegation row is locked so its access counter can be bumped atomically.
func grantFor(ctx context.Context, q querier, st *shareState, b *token.Business, now time.Time, lock bool) (*grant, error) {
	if b == nil || b.ID == "" {
		return nil, ErrNotDelegated
	}
	ceiling := narrower(st.Scope, tokenScopeCap(b))

	query := `SELECT id, scope, COALESCE(scan_scope, ''), expires_at, max_accesses, access_count
		 FROM delegations
		 WHERE share_id = $1 AND to_business_id = $2 AND active = TRUE
		 ORDER BY created_at DESC, id DESC LIMIT 1`
	if lock {
		query += ` FOR UPDATE`
	}
	var (
		g           grant
		expiresAt   *time.Time
		maxAccesses *int
		accessCount int
	)
	err := q.QueryRow(ctx, query, st.ID, b.ID).
		Scan(&g.DelegationID, &g.Scope, &g.ScanScope, &expiresAt, &maxAccesses, &accessCount)
	switch {
	case err == nil:
		if expiresAt != nil && !now.Before(*expiresAt) {
			return nil, ErrDelegationExpired
		}
		if maxAccesses != nil && accessCount >= *maxAccesses {
			return nil, ErrDelegationMaxHits
		}
		g.Scope = narrower(g.Scope, ceiling)
		if g.ScanScope != "" {
			g.ScanScope = narrower(g.ScanScope, ceiling)
		}
		return &g, nil
	case errors.Is(err, pgx.ErrNoRows) || isInvalidInput(err):
		if st.DelegatedTo != "" && st.DelegatedTo == b.ID {
			return &grant{Scope: ceiling, ScanScope: ceiling}, nil
		}
		return nil, ErrNotDelegated
	default:
		return nil, err
	}
}

// countAccess bumps the share's access counter and, when the access went
// through a delegation, that delegation's counter. Callers hold the row locks.
func countAccess(ctx context.Context, tx pgx.Tx, shareID, delegationID string) error {
	if _, err := tx.Exec(ctx, `UPDATE shares SET access_count = access_count + 1 WHERE id = $1`, shareID); err != nil {
		return err
	}
	if delegationID != "" {
		if _, err := tx.Exec(ctx, `UPDATE delegations SET access_count = access_count + 1 WHERE id = $1`, delegationID); err != nil {
			return err
		}
	}
	return nil
}

// accessLogEntry is one row of the owner-visible audit trail.
type accessLogEntry struct {
	ShareID        string
	Event          string
	Outcome        string
	Reason         string
	IP             string
	UserAgent      string
	BusinessID     string
	BusinessName   string
	CourierID      string
	LabelReference string
	// ReaderID and ReaderName identify a person reading a pass issued to them.
	ReaderID   string
	ReaderName string
}

func insertAccessLog(ctx context.Context, q querier, e accessLogEntry) error {
	_, err := q.Exec(ctx,
		`INSERT INTO access_logs
		   (share_id, event, outcome, reason, ip, user_agent, business_id, business_name, courier_id, label_reference,
		    reader_user_id, reader_name)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
		e.ShareID, e.Event, e.Outcome, e.Reason, e.IP, e.UserAgent,
		nilIfEmpty(e.BusinessID), e.BusinessName, e.CourierID, e.LabelReference,
		nilIfEmpty(e.ReaderID), e.ReaderName,
	)
	return err
}

func businessIdentity(b *token.Business) (id, name string) {
	if b == nil {
		return "", ""
	}
	return b.ID, b.Name
}

func nilIfEmpty(s string) interface{} {
	if s == "" {
		return nil
	}
	return s
}
