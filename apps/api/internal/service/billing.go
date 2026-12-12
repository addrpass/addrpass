package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Plan limits
var PlanLimits = map[string]PlanConfig{
	"free":       {Addresses: 3, Shares: 10, ResolutionsPerMonth: 250, HardLimit: true, OpenRequests: 3, RequestAnswers: 100},
	"pro":        {Addresses: -1, Shares: -1, ResolutionsPerMonth: 1000, HardLimit: false, OpenRequests: -1, RequestAnswers: -1},
	"business":   {Addresses: -1, Shares: -1, ResolutionsPerMonth: 10000, HardLimit: false, OpenRequests: -1, RequestAnswers: -1},
	"enterprise": {Addresses: -1, Shares: -1, ResolutionsPerMonth: -1, HardLimit: false, OpenRequests: -1, RequestAnswers: -1},
}

type PlanConfig struct {
	Addresses           int  // -1 = unlimited
	Shares              int  // -1 = unlimited
	ResolutionsPerMonth int  // -1 = unlimited
	HardLimit           bool // true = reject when over limit; false = allow and bill overage
	OpenRequests        int  // address requests open at one time; -1 = unlimited
	RequestAnswers      int  // answers one address request can hold; -1 = unlimited
}

type BillingService struct {
	db *pgxpool.Pool
}

func NewBillingService(db *pgxpool.Pool) *BillingService {
	return &BillingService{db: db}
}

// GetUserPlan returns the user's current plan.
func (s *BillingService) GetUserPlan(ctx context.Context, userID string) (string, error) {
	var plan string
	err := s.db.QueryRow(ctx, `SELECT plan FROM users WHERE id = $1`, userID).Scan(&plan)
	if err != nil {
		return "free", err
	}
	return plan, nil
}

// CurrentMonth returns the current billing month string (e.g., "2026-03").
func CurrentMonth() string {
	return time.Now().UTC().Format("2006-01")
}

// ErrResolutionLimit is returned when the owner's plan has a hard monthly
// resolution limit and it has been reached.
var ErrResolutionLimit = errors.New("monthly resolution limit reached")

// consumeResolution counts one resolution against the share owner's monthly
// quota. It runs inside the caller's transaction, so the count only sticks if
// the access itself commits, and on hard-limit plans the increment is
// conditional: when the limit is already reached nothing is written and
// ErrResolutionLimit is returned. Token resolutions and courier scans both
// go through here.
func consumeResolution(ctx context.Context, tx pgx.Tx, ownerID string) error {
	return consumeResolutions(ctx, tx, ownerID, 1)
}

// consumeResolutions counts n resolutions against a user's monthly quota, all
// or nothing: on a hard-limit plan without room for all n, nothing is written.
// Reads of address-request answers are counted here against the collector.
func consumeResolutions(ctx context.Context, tx pgx.Tx, userID string, n int) error {
	if n <= 0 {
		return nil
	}
	var plan string
	if err := tx.QueryRow(ctx, `SELECT plan FROM users WHERE id = $1`, userID).Scan(&plan); err != nil {
		return err
	}

	limit := -1 // no hard limit: always count (overage is billed)
	if cfg, ok := PlanLimits[plan]; ok && cfg.HardLimit && cfg.ResolutionsPerMonth >= 0 {
		limit = cfg.ResolutionsPerMonth
	}
	if limit >= 0 && n > limit {
		return ErrResolutionLimit
	}

	var count int
	err := tx.QueryRow(ctx,
		`INSERT INTO usage_records (user_id, month, resolutions)
		 VALUES ($1, $2, $4)
		 ON CONFLICT (user_id, month)
		 DO UPDATE SET resolutions = usage_records.resolutions + $4
		 WHERE $3::int < 0 OR usage_records.resolutions + $4 <= $3::int
		 RETURNING resolutions`,
		userID, CurrentMonth(), limit, n,
	).Scan(&count)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrResolutionLimit
	}
	return err
}

// GetMonthlyUsage returns the current month's resolution count for a user.
func (s *BillingService) GetMonthlyUsage(ctx context.Context, userID string) (int, error) {
	month := CurrentMonth()
	var count int
	err := s.db.QueryRow(ctx,
		`SELECT COALESCE((SELECT resolutions FROM usage_records WHERE user_id = $1 AND month = $2), 0)`,
		userID, month,
	).Scan(&count)
	return count, err
}

// GetUsageHistory returns the last N months of usage for a user.
func (s *BillingService) GetUsageHistory(ctx context.Context, userID string, months int) ([]UsageRecord, error) {
	rows, err := s.db.Query(ctx,
		`SELECT month, resolutions FROM usage_records
		 WHERE user_id = $1 ORDER BY month DESC LIMIT $2`,
		userID, months,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var records []UsageRecord
	for rows.Next() {
		var r UsageRecord
		if err := rows.Scan(&r.Month, &r.Resolutions); err != nil {
			return nil, err
		}
		records = append(records, r)
	}
	if records == nil {
		records = []UsageRecord{}
	}
	return records, nil
}

type UsageRecord struct {
	Month       string `json:"month"`
	Resolutions int    `json:"resolutions"`
}

// Returned when a plan's address or pass allowance is used up.
var (
	ErrAddressLimit = errors.New("address limit reached for your plan")
	ErrShareLimit   = errors.New("pass limit reached for your plan")
	ErrRequestLimit = errors.New("open request limit reached for your plan")
)

// planConfig returns the limits of a plan. A plan this table does not know is
// held to the free limits, never treated as unlimited.
func planConfig(plan string) PlanConfig {
	if cfg, ok := PlanLimits[plan]; ok {
		return cfg
	}
	return PlanLimits["free"]
}

// userPlanConfig reads the limits of the user's plan. With lock the user row
// is locked (FOR UPDATE), so two creations by the same account cannot both
// pass a count check taken before either has inserted.
func userPlanConfig(ctx context.Context, q querier, userID string, lock bool) (PlanConfig, error) {
	query := `SELECT plan FROM users WHERE id = $1`
	if lock {
		query += ` FOR UPDATE`
	}
	var plan string
	if err := q.QueryRow(ctx, query, userID).Scan(&plan); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return PlanConfig{}, ErrUserNotFound
		}
		return PlanConfig{}, err
	}
	return planConfig(plan), nil
}

// countAddresses is what counts against the address allowance: every stored address.
func countAddresses(ctx context.Context, q querier, userID string) (int, error) {
	var n int
	err := q.QueryRow(ctx, `SELECT COUNT(*) FROM addresses WHERE user_id = $1`, userID).Scan(&n)
	return n, err
}

// countShares is what counts against the pass allowance: shares that have not
// been revoked, including the ones created through the OAuth consent flow.
// A pass that answers an address request is not counted: its limits are the
// collector's, not the answerer's.
func countShares(ctx context.Context, q querier, userID string) (int, error) {
	var n int
	err := q.QueryRow(ctx,
		`SELECT COUNT(*) FROM shares WHERE user_id = $1 AND active = TRUE AND request_id IS NULL`, userID).Scan(&n)
	return n, err
}

// openRequestSQL is true for an address request that still takes answers.
const openRequestSQL = `closed_at IS NULL AND (closes_at IS NULL OR closes_at > NOW())`

func countOpenRequests(ctx context.Context, q querier, userID string) (int, error) {
	var n int
	err := q.QueryRow(ctx, `SELECT COUNT(*) FROM address_requests WHERE user_id = $1 AND `+openRequestSQL, userID).Scan(&n)
	return n, err
}

// requestAllowance returns ErrRequestLimit when the user's plan has no room
// for another open address request.
func requestAllowance(ctx context.Context, q querier, userID string, lock bool) error {
	cfg, err := userPlanConfig(ctx, q, userID, lock)
	if err != nil {
		return err
	}
	if cfg.OpenRequests < 0 {
		return nil
	}
	n, err := countOpenRequests(ctx, q, userID)
	if err != nil {
		return err
	}
	if n >= cfg.OpenRequests {
		return ErrRequestLimit
	}
	return nil
}

// addressAllowance returns ErrAddressLimit when the user's plan has no room
// for another address. Any failure to find out is an error: the check fails closed.
func addressAllowance(ctx context.Context, q querier, userID string, lock bool) error {
	cfg, err := userPlanConfig(ctx, q, userID, lock)
	if err != nil {
		return err
	}
	if cfg.Addresses < 0 {
		return nil
	}
	n, err := countAddresses(ctx, q, userID)
	if err != nil {
		return err
	}
	if n >= cfg.Addresses {
		return ErrAddressLimit
	}
	return nil
}

// shareAllowance is addressAllowance for passes (shares).
func shareAllowance(ctx context.Context, q querier, userID string, lock bool) error {
	cfg, err := userPlanConfig(ctx, q, userID, lock)
	if err != nil {
		return err
	}
	if cfg.Shares < 0 {
		return nil
	}
	n, err := countShares(ctx, q, userID)
	if err != nil {
		return err
	}
	if n >= cfg.Shares {
		return ErrShareLimit
	}
	return nil
}

// CheckAddressLimit checks if the user can create another address.
func (s *BillingService) CheckAddressLimit(ctx context.Context, userID string) (bool, error) {
	err := addressAllowance(ctx, s.db, userID, false)
	if errors.Is(err, ErrAddressLimit) {
		return false, nil
	}
	return err == nil, err
}

// CheckShareLimit checks if the user can create another share.
func (s *BillingService) CheckShareLimit(ctx context.Context, userID string) (bool, error) {
	err := shareAllowance(ctx, s.db, userID, false)
	if errors.Is(err, ErrShareLimit) {
		return false, nil
	}
	return err == nil, err
}

// Allowance is how much of the plan's address and pass allowance is in use.
// A limit of -1 means unlimited.
type Allowance struct {
	AddressesUsed  int
	AddressesLimit int
	SharesUsed     int
	SharesLimit    int
	// Address requests open now, and how many answers each may hold.
	RequestsOpen        int
	RequestsLimit       int
	RequestAnswersLimit int
}

// GetAllowance counts the user's addresses and passes the same way the limit
// checks do.
func (s *BillingService) GetAllowance(ctx context.Context, userID string) (*Allowance, error) {
	cfg, err := userPlanConfig(ctx, s.db, userID, false)
	if err != nil {
		return nil, err
	}
	a := Allowance{
		AddressesLimit: cfg.Addresses, SharesLimit: cfg.Shares,
		RequestsLimit: cfg.OpenRequests, RequestAnswersLimit: cfg.RequestAnswers,
	}
	if a.RequestsLimit < 0 {
		a.RequestsLimit = -1
	}
	if a.RequestAnswersLimit < 0 {
		a.RequestAnswersLimit = -1
	}
	if a.AddressesLimit < 0 {
		a.AddressesLimit = -1
	}
	if a.SharesLimit < 0 {
		a.SharesLimit = -1
	}
	if a.AddressesUsed, err = countAddresses(ctx, s.db, userID); err != nil {
		return nil, err
	}
	if a.SharesUsed, err = countShares(ctx, s.db, userID); err != nil {
		return nil, err
	}
	if a.RequestsOpen, err = countOpenRequests(ctx, s.db, userID); err != nil {
		return nil, err
	}
	return &a, nil
}

// UpdatePlan updates a user's plan and resolution limit.
func (s *BillingService) UpdatePlan(ctx context.Context, userID, plan string) error {
	config, ok := PlanLimits[plan]
	if !ok {
		return fmt.Errorf("unknown plan: %s", plan)
	}

	limit := config.ResolutionsPerMonth
	if limit < 0 {
		limit = 999999999
	}

	_, err := s.db.Exec(ctx,
		`UPDATE users SET plan = $1, plan_resolution_limit = $2 WHERE id = $3`,
		plan, limit, userID,
	)
	return err
}

// SetStripeCustomer links a Stripe customer ID to a user.
func (s *BillingService) SetStripeCustomer(ctx context.Context, userID, customerID string) error {
	_, err := s.db.Exec(ctx,
		`UPDATE users SET stripe_customer_id = $1 WHERE id = $2`,
		customerID, userID,
	)
	return err
}

// SetStripeSubscription links a Stripe subscription ID to a user.
func (s *BillingService) SetStripeSubscription(ctx context.Context, userID, subscriptionID string) error {
	_, err := s.db.Exec(ctx,
		`UPDATE users SET stripe_subscription_id = $1 WHERE id = $2`,
		subscriptionID, userID,
	)
	return err
}

// LogBillingEvent records a billing event for audit.
func (s *BillingService) LogBillingEvent(ctx context.Context, userID, eventID, eventType string, payload interface{}) {
	_, _ = s.db.Exec(ctx,
		`INSERT INTO billing_events (user_id, stripe_event_id, event_type, payload)
		 VALUES ($1, $2, $3, $4)`,
		nilIfEmpty(userID), eventID, eventType, payload,
	)
}

// GetUnreportedUsage returns all usage records that haven't been reported to Stripe yet.
func (s *BillingService) GetUnreportedUsage(ctx context.Context) ([]UnreportedUsage, error) {
	rows, err := s.db.Query(ctx,
		`SELECT ur.id, ur.user_id, ur.month, ur.resolutions, u.plan, u.stripe_subscription_id
		 FROM usage_records ur
		 JOIN users u ON ur.user_id = u.id
		 WHERE ur.reported_to_stripe = FALSE
		   AND u.plan IN ('pro', 'business')
		   AND u.stripe_subscription_id IS NOT NULL
		   AND ur.month < $1`,
		CurrentMonth(),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var records []UnreportedUsage
	for rows.Next() {
		var r UnreportedUsage
		if err := rows.Scan(&r.RecordID, &r.UserID, &r.Month, &r.Resolutions, &r.Plan, &r.SubscriptionID); err != nil {
			return nil, err
		}

		config := PlanLimits[r.Plan]
		overage := r.Resolutions - config.ResolutionsPerMonth
		if overage > 0 {
			r.Overage = overage
		}
		records = append(records, r)
	}
	if records == nil {
		records = []UnreportedUsage{}
	}
	return records, nil
}

type UnreportedUsage struct {
	RecordID       string `json:"record_id"`
	UserID         string `json:"user_id"`
	Month          string `json:"month"`
	Resolutions    int    `json:"resolutions"`
	Plan           string `json:"plan"`
	SubscriptionID string `json:"subscription_id"`
	Overage        int    `json:"overage"`
}

// MarkReported marks a usage record as reported to Stripe.
func (s *BillingService) MarkReported(ctx context.Context, recordID string) error {
	_, err := s.db.Exec(ctx, `UPDATE usage_records SET reported_to_stripe = TRUE WHERE id = $1`, recordID)
	return err
}
