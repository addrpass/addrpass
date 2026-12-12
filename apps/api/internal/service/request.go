package service

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
)

var (
	ErrRequestNotFound = errors.New("request not found")
	ErrRequestInvalid  = errors.New("invalid request")
	ErrRequestClosed   = errors.New("this request is closed")
	ErrRequestFull     = errors.New("this request cannot take more answers")
	ErrOwnRequest      = errors.New("this is your own request")
	ErrAnswerNotFound  = errors.New("answer not found")
	ErrAnswerWithdrawn = errors.New("this answer was withdrawn")
)

const (
	maxRequestTitle = 120
	maxRequestNote  = 500
)

// RequestService runs address requests: a collector publishes one link, and
// each person who answers issues a pass that only the collector can read.
//
// The limits of a request are the collector's. An answer does not count
// toward the answerer's pass allowance, and every address the collector reads
// counts against the collector's monthly resolutions.
type RequestService struct {
	db    *pgxpool.Pool
	vault *AddressVault
}

func NewRequestService(db *pgxpool.Pool, vault *AddressVault) *RequestService {
	return &RequestService{db: db, vault: vault}
}

const requestColumns = `id, user_id, token, title, note, scope, closes_at, closed_at, created_at, (` + openRequestSQL + `)`

func scanRequest(row pgx.Row, r *model.AddressRequest) error {
	return row.Scan(&r.ID, &r.UserID, &r.Token, &r.Title, &r.Note, &r.Scope, &r.ClosesAt, &r.ClosedAt, &r.CreatedAt, &r.Open)
}

func (s *RequestService) Create(ctx context.Context, userID string, req model.CreateAddressRequestRequest) (*model.AddressRequest, error) {
	title, note := strings.TrimSpace(req.Title), strings.TrimSpace(req.Note)
	if req.Scope == "" {
		req.Scope = model.ScopeDelivery
	}
	if title == "" || utf8.RuneCountInString(title) > maxRequestTitle || utf8.RuneCountInString(note) > maxRequestNote ||
		!validScope(req.Scope) || (req.ClosesAt != nil && !req.ClosesAt.After(time.Now())) {
		return nil, ErrRequestInvalid
	}

	linkToken, err := generateToken()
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
	if err := requestAllowance(ctx, tx, userID, true); err != nil {
		return nil, err
	}

	var r model.AddressRequest
	err = scanRequest(tx.QueryRow(ctx,
		`INSERT INTO address_requests (user_id, token, title, note, scope, closes_at)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING `+requestColumns,
		userID, linkToken, title, note, req.Scope, req.ClosesAt,
	), &r)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &r, nil
}

// answerRow is one answer with what its state depends on.
type answerRow struct {
	model.RequestAnswer
	RequestID string
}

// answerState works out what the collector sees: an answer that cannot be
// read is withdrawn; one never read is new; one whose address (or choice of
// address) is newer than the last read has changed.
func answerState(active bool, expiresAt *time.Time, changedAt time.Time, lastRead *time.Time, now time.Time) string {
	switch {
	case !active || (expiresAt != nil && !now.Before(*expiresAt)):
		return model.AnswerWithdrawn
	case lastRead == nil:
		return model.AnswerNew
	case changedAt.After(*lastRead):
		return model.AnswerChanged
	default:
		return model.AnswerRead
	}
}

// answers lists the answers to the collector's requests: to one request when
// requestID is set, to all of them otherwise. Newest answer first.
func (s *RequestService) answers(ctx context.Context, q querier, collectorID, requestID string) ([]answerRow, error) {
	rows, err := q.Query(ctx,
		`SELECT sh.id, sh.request_id, u.name, sh.active, sh.expires_at,
		        COALESCE(sh.answered_at, sh.created_at), a.updated_at,
		        (SELECT MAX(al.access_at) FROM access_logs al
		          WHERE al.share_id = sh.id AND al.reader_user_id = $1 AND al.outcome = 'allowed')
		 FROM shares sh
		 JOIN address_requests ar ON ar.id = sh.request_id
		 JOIN users u ON u.id = sh.user_id
		 JOIN addresses a ON a.id = sh.address_id
		 WHERE ar.user_id = $1 AND sh.grantee_user_id = $1 AND ($2 = '' OR ar.id::text = $2)
		 ORDER BY COALESCE(sh.answered_at, sh.created_at) DESC, sh.id`,
		collectorID, requestID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	now := time.Now()
	list := []answerRow{}
	for rows.Next() {
		var (
			a          answerRow
			active     bool
			expiresAt  *time.Time
			addrChange time.Time
		)
		if err := rows.Scan(&a.ShareID, &a.RequestID, &a.Name, &active, &expiresAt, &a.AnsweredAt, &addrChange, &a.LastReadAt); err != nil {
			return nil, err
		}
		changedAt := a.AnsweredAt
		if addrChange.After(changedAt) {
			changedAt = addrChange
		}
		a.State = answerState(active, expiresAt, changedAt, a.LastReadAt, now)
		list = append(list, a)
	}
	return list, rows.Err()
}

func tally(r *model.AddressRequest, state string) {
	switch state {
	case model.AnswerWithdrawn:
		r.Withdrawn++
		return
	case model.AnswerNew:
		r.Unread++
	case model.AnswerChanged:
		r.Changed++
	}
	r.Answers++
}

// List returns the collector's requests, newest first, with answer counts.
func (s *RequestService) List(ctx context.Context, userID string) ([]model.AddressRequest, error) {
	rows, err := s.db.Query(ctx,
		`SELECT `+requestColumns+` FROM address_requests WHERE user_id = $1 ORDER BY created_at DESC, id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []model.AddressRequest{}
	index := map[string]int{}
	for rows.Next() {
		var r model.AddressRequest
		if err := scanRequest(rows, &r); err != nil {
			return nil, err
		}
		index[r.ID] = len(list)
		list = append(list, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()

	answers, err := s.answers(ctx, s.db, userID, "")
	if err != nil {
		return nil, err
	}
	for _, a := range answers {
		if i, ok := index[a.RequestID]; ok {
			tally(&list[i], a.State)
		}
	}
	return list, nil
}

func (s *RequestService) load(ctx context.Context, q querier, userID, requestID string) (*model.AddressRequest, error) {
	var r model.AddressRequest
	err := scanRequest(q.QueryRow(ctx,
		`SELECT `+requestColumns+` FROM address_requests WHERE id = $1 AND user_id = $2`, requestID, userID), &r)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || isInvalidInput(err) {
			return nil, ErrRequestNotFound
		}
		return nil, err
	}
	return &r, nil
}

// Get returns one request with its answers. No address is read here.
func (s *RequestService) Get(ctx context.Context, userID, requestID string) (*model.AddressRequestDetail, error) {
	r, err := s.load(ctx, s.db, userID, requestID)
	if err != nil {
		return nil, err
	}
	rows, err := s.answers(ctx, s.db, userID, r.ID)
	if err != nil {
		return nil, err
	}
	detail := model.AddressRequestDetail{Answers: make([]model.RequestAnswer, 0, len(rows))}
	for _, a := range rows {
		tally(r, a.State)
		detail.Answers = append(detail.Answers, a.RequestAnswer)
	}
	detail.Request = *r
	return &detail, nil
}

// Close stops a request from taking new answers. The answers already given
// stay readable.
func (s *RequestService) Close(ctx context.Context, userID, requestID string) error {
	tag, err := s.db.Exec(ctx,
		`UPDATE address_requests SET closed_at = COALESCE(closed_at, NOW()) WHERE id = $1 AND user_id = $2`,
		requestID, userID)
	if err != nil {
		if isInvalidInput(err) {
			return ErrRequestNotFound
		}
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrRequestNotFound
	}
	return nil
}

// Delete removes a request and revokes every pass that answered it. The
// answerers keep their (now revoked) pass and its access log.
func (s *RequestService) Delete(ctx context.Context, userID, requestID string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	r, err := s.load(ctx, tx, userID, requestID)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE shares SET active = FALSE WHERE request_id = $1`, r.ID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM address_requests WHERE id = $1`, r.ID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// maskEmail keeps enough of an address to recognise it and no more:
// "mara@example.com" becomes "m•••@example.com".
func maskEmail(email string) string {
	at := strings.LastIndex(email, "@")
	if at <= 0 {
		return ""
	}
	first, _ := utf8.DecodeRuneInString(email)
	return string(first) + "•••" + email[at:]
}

// Link returns what the holder of a request link may see before answering.
func (s *RequestService) Link(ctx context.Context, linkToken string) (*model.RequestLink, error) {
	var (
		l     model.RequestLink
		email string
	)
	err := s.db.QueryRow(ctx,
		`SELECT ar.id, ar.title, ar.note, ar.scope, ar.closes_at, ar.open, u.name, u.email
		 FROM (SELECT *, (`+openRequestSQL+`) AS open FROM address_requests WHERE token = $1) ar
		 JOIN users u ON u.id = ar.user_id`,
		linkToken,
	).Scan(&l.ID, &l.Title, &l.Note, &l.Scope, &l.ClosesAt, &l.Open, &l.RequesterName, &email)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrRequestNotFound
		}
		return nil, err
	}
	l.RequesterEmail = maskEmail(email)
	return &l, nil
}

// Answer issues the caller's pass for a request, or changes the address of
// the pass they already gave. Answering again after withdrawing gives the
// collector access again.
//
// The pass is readable by the collector only, at the scope the request asked
// for. It is not held to the answerer's pass allowance; the number of answers
// a request may hold comes from the collector's plan.
func (s *RequestService) Answer(ctx context.Context, userID, linkToken, addressID string) (*model.Share, error) {
	shareToken, err := generateToken()
	if err != nil {
		return nil, err
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// The request row is locked, so the count of answers below is exact.
	var (
		requestID, collectorID string
		scope                  model.ShareScope
		open                   bool
	)
	err = tx.QueryRow(ctx,
		`SELECT id, user_id, scope, (`+openRequestSQL+`) FROM address_requests WHERE token = $1 FOR UPDATE`, linkToken,
	).Scan(&requestID, &collectorID, &scope, &open)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrRequestNotFound
		}
		return nil, err
	}
	if collectorID == userID {
		return nil, ErrOwnRequest
	}
	if !open {
		return nil, ErrRequestClosed
	}

	var (
		existingID string
		live       bool
	)
	err = tx.QueryRow(ctx,
		`SELECT id, active FROM shares WHERE request_id = $1 AND user_id = $2 FOR UPDATE`, requestID, userID,
	).Scan(&existingID, &live)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	// A new answer, or one given again after withdrawing, takes a place.
	if !live {
		cfg, err := userPlanConfig(ctx, tx, collectorID, false)
		if err != nil {
			return nil, err
		}
		if cfg.RequestAnswers >= 0 {
			var n int
			if err := tx.QueryRow(ctx,
				`SELECT COUNT(*) FROM shares WHERE request_id = $1 AND active = TRUE`, requestID).Scan(&n); err != nil {
				return nil, err
			}
			if n >= cfg.RequestAnswers {
				return nil, ErrRequestFull
			}
		}
	}

	// The address must belong to the caller, exactly as for any other pass.
	var share model.Share
	if existingID == "" {
		err = scanShare(tx.QueryRow(ctx,
			`INSERT INTO shares (address_id, user_id, token, access_type, scope, request_id, grantee_user_id, answered_at)
			 SELECT a.id, a.user_id, $3, $4, $5, $6, $7, NOW()
			 FROM addresses a WHERE a.id = $1 AND a.user_id = $2
			 RETURNING `+shareColumns,
			addressID, userID, shareToken, model.ShareAccessAuthenticated, scope, requestID, collectorID,
		), &share)
	} else {
		err = scanShare(tx.QueryRow(ctx,
			`UPDATE shares
			 SET answered_at = CASE WHEN address_id <> $1 OR NOT active THEN NOW() ELSE answered_at END,
			     address_id = $1, active = TRUE, scope = $4, grantee_user_id = $5
			 WHERE id = $3 AND EXISTS (SELECT 1 FROM addresses WHERE id = $1 AND user_id = $2)
			 RETURNING `+shareColumns,
			addressID, userID, existingID, scope, collectorID,
		), &share)
	}
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || isInvalidInput(err) {
			return nil, ErrAddressNotFound
		}
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	share.RequestID = requestID
	return &share, nil
}

// ReadRequest describes the collector reading answers.
type ReadRequest struct {
	UserID    string
	RequestID string
	ShareID   string // one answer; empty reads every answer (an export)
	IP        string
	UserAgent string
}

// AnswerRead is one answer as read by the collector, with what the caller
// needs to notify the address owner.
type AnswerRead struct {
	model.AnswerAddress
	AnsweredAt time.Time
	OwnerID    string
	Token      string
}

// ReadResult is the outcome of ReadRequest.
type ReadResult struct {
	Request model.AddressRequest
	Answers []AnswerRead
}

// Read returns the address of one answer, or of every readable answer when
// no share is named (an export).
//
// Everything happens in one transaction under row locks: each address read
// counts against the collector's monthly resolutions, bumps the pass's access
// counter and is written to the answerer's access log, or nothing is.
// An export that does not fit the collector's plan consumes nothing.
func (s *RequestService) Read(ctx context.Context, req ReadRequest) (*ReadResult, error) {
	event := model.AccessEventResolve
	if req.ShareID == "" {
		event = model.AccessEventExport
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	r, err := s.load(ctx, tx, req.UserID, req.RequestID)
	if err != nil {
		return nil, err
	}
	var readerName string
	if err := tx.QueryRow(ctx,
		`SELECT CASE WHEN name <> '' THEN name ELSE email END FROM users WHERE id = $1`, req.UserID).Scan(&readerName); err != nil {
		return nil, err
	}

	rows, err := tx.Query(ctx,
		`SELECT sh.id, sh.user_id, sh.address_id, sh.token, sh.scope, sh.active, sh.expires_at,
		        COALESCE(sh.answered_at, sh.created_at), u.name
		 FROM shares sh JOIN users u ON u.id = sh.user_id
		 WHERE sh.request_id = $1 AND sh.grantee_user_id = $2 AND ($3 = '' OR sh.id::text = $3)
		 ORDER BY sh.id
		 FOR UPDATE OF sh`,
		r.ID, req.UserID, req.ShareID,
	)
	if err != nil {
		return nil, err
	}
	type target struct {
		AnswerRead
		addressID string
		scope     model.ShareScope
	}
	now := time.Now()
	var targets []target
	for rows.Next() {
		var (
			t         target
			active    bool
			expiresAt *time.Time
		)
		if err := rows.Scan(&t.ShareID, &t.OwnerID, &t.addressID, &t.Token, &t.scope, &active, &expiresAt, &t.AnsweredAt, &t.Name); err != nil {
			rows.Close()
			return nil, err
		}
		if !active || (expiresAt != nil && !now.Before(*expiresAt)) {
			if req.ShareID != "" {
				rows.Close()
				return nil, ErrAnswerWithdrawn
			}
			continue // an export skips what can no longer be read
		}
		targets = append(targets, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if req.ShareID != "" && len(targets) == 0 {
		return nil, ErrAnswerNotFound
	}

	// Quota first: a read refused for the plan limit consumes nothing.
	if err := consumeResolutions(ctx, tx, req.UserID, len(targets)); err != nil {
		return nil, err
	}

	result := &ReadResult{Request: *r, Answers: make([]AnswerRead, 0, len(targets))}
	for _, t := range targets {
		if err := countAccess(ctx, tx, t.ShareID, ""); err != nil {
			return nil, err
		}
		if err := insertAccessLog(ctx, tx, accessLogEntry{
			ShareID: t.ShareID, Event: event, Outcome: model.OutcomeAllowed,
			IP: req.IP, UserAgent: req.UserAgent, ReaderID: req.UserID, ReaderName: readerName,
		}); err != nil {
			return nil, err
		}
		addr, err := s.vault.load(ctx, tx, t.addressID)
		if err != nil {
			return nil, err
		}
		if addr.UserID != t.OwnerID {
			return nil, ErrAddressNotFound
		}
		t.Scope = string(t.scope)
		t.Address = applyScopeToAddress(*addr, t.scope)
		result.Answers = append(result.Answers, t.AnswerRead)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	sort.SliceStable(result.Answers, func(i, j int) bool {
		return strings.ToLower(result.Answers[i].Name) < strings.ToLower(result.Answers[j].Name)
	})
	return result, nil
}
