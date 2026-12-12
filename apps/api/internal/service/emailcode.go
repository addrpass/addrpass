package service

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/addrpass/addrpass/apps/api/internal/mailer"
	"github.com/addrpass/addrpass/apps/api/internal/model"
)

const (
	purposeVerify = "verify"
	purposeReset  = "reset"

	emailCodeTTL      = 15 * time.Minute
	emailCodeCooldown = 60 * time.Second
	emailCodeAttempts = 5

	// UnverifiedAccountTTL is how long an account may stay unverified before
	// PurgeUnverified removes it.
	UnverifiedAccountTTL = 7 * 24 * time.Hour
)

var (
	ErrInvalidEmail    = errors.New("a valid email address is required")
	ErrInvalidCode     = errors.New("the code is invalid or has expired")
	ErrCodeCooldown    = errors.New("a code was sent less than a minute ago")
	ErrAlreadyVerified = errors.New("email is already verified")
	ErrEmailNotSent    = errors.New("the email could not be sent")
)

// NormalizeEmail lowercases and validates an address. It rejects anything
// that could never receive mail, such as a domain without a dot.
func NormalizeEmail(raw string) (string, error) {
	e := strings.ToLower(strings.TrimSpace(raw))
	if len(e) > 254 || strings.ContainsAny(e, " <>,;") {
		return "", ErrInvalidEmail
	}
	addr, err := mail.ParseAddress(e)
	if err != nil || addr.Address != e {
		return "", ErrInvalidEmail
	}
	at := strings.LastIndex(e, "@")
	domain := e[at+1:]
	dot := strings.LastIndex(domain, ".")
	if dot <= 0 || dot >= len(domain)-2 {
		return "", ErrInvalidEmail
	}
	return e, nil
}

func newEmailCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

// hashEmailCode keys the hash with the server secret so a database leak alone
// does not reveal live six-digit codes.
func (s *AuthService) hashEmailCode(userID, purpose, code string) string {
	m := hmac.New(sha256.New, []byte(s.jwtSecret))
	m.Write([]byte("email-code|" + userID + "|" + purpose + "|" + code))
	return hex.EncodeToString(m.Sum(nil))
}

// issueCode stores a fresh code for the user and mails it. Older codes of the
// same purpose stop working.
func (s *AuthService) issueCode(ctx context.Context, userID, email, purpose string) error {
	var last *time.Time
	if err := s.db.QueryRow(ctx,
		`SELECT MAX(created_at) FROM email_codes WHERE user_id = $1 AND purpose = $2`, userID, purpose,
	).Scan(&last); err != nil {
		return err
	}
	if last != nil && time.Since(*last) < emailCodeCooldown {
		return ErrCodeCooldown
	}

	code, err := newEmailCode()
	if err != nil {
		return err
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx,
		`UPDATE email_codes SET consumed_at = NOW() WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
		userID, purpose); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO email_codes (user_id, purpose, code_hash, expires_at) VALUES ($1, $2, $3, $4)`,
		userID, purpose, s.hashEmailCode(userID, purpose, code), time.Now().Add(emailCodeTTL)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}

	msg := mailer.Message{To: email}
	if purpose == purposeVerify {
		msg.Subject = code + " is your AddrPass verification code"
		msg.Text = "Your AddrPass verification code is " + code + ".\n\nIt expires in 15 minutes. If you did not create an AddrPass account, ignore this email.\n"
	} else {
		msg.Subject = code + " is your AddrPass password reset code"
		msg.Text = "Your AddrPass password reset code is " + code + ".\n\nIt expires in 15 minutes. If you did not ask to reset your password, ignore this email. Your password has not changed.\n"
	}
	if err := s.mail.Send(ctx, msg); err != nil {
		return fmt.Errorf("%w: %v", ErrEmailNotSent, err)
	}
	return nil
}

// checkCode consumes the user's live code if it matches. A wrong guess counts
// against the code; after emailCodeAttempts it is dead.
func (s *AuthService) checkCode(ctx context.Context, tx pgx.Tx, userID, purpose, code string) error {
	var id, hash string
	var attempts int
	err := tx.QueryRow(ctx,
		`SELECT id, code_hash, attempts FROM email_codes
		 WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > NOW()
		 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, userID, purpose,
	).Scan(&id, &hash, &attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrInvalidCode
	}
	if err != nil {
		return err
	}
	if attempts >= emailCodeAttempts {
		return ErrInvalidCode
	}
	want := s.hashEmailCode(userID, purpose, strings.TrimSpace(code))
	if subtle.ConstantTimeCompare([]byte(want), []byte(hash)) != 1 {
		// Recorded outside the caller's transaction outcome on purpose: the
		// caller commits after a wrong guess so the attempt is kept.
		if _, err := tx.Exec(ctx, `UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1`, id); err != nil {
			return err
		}
		return ErrInvalidCode
	}
	_, err = tx.Exec(ctx, `UPDATE email_codes SET consumed_at = NOW() WHERE id = $1`, id)
	return err
}

// VerifyEmail marks the user's email as verified when the code matches.
func (s *AuthService) VerifyEmail(ctx context.Context, userID, code string) (*model.User, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	checkErr := s.checkCode(ctx, tx, userID, purposeVerify, code)
	if checkErr != nil && !errors.Is(checkErr, ErrInvalidCode) {
		return nil, checkErr
	}
	if checkErr == nil {
		if _, err := tx.Exec(ctx,
			`UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $1`, userID); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	if checkErr != nil {
		return nil, checkErr
	}
	return s.GetUser(ctx, userID)
}

// ResendVerification mails a new verification code.
func (s *AuthService) ResendVerification(ctx context.Context, userID string) error {
	u, err := s.GetUser(ctx, userID)
	if err != nil {
		return err
	}
	if u.EmailVerified {
		return ErrAlreadyVerified
	}
	return s.issueCode(ctx, u.ID, u.Email, purposeVerify)
}

// RequestPasswordReset mails a reset code if the account exists. It reports
// nothing about whether it does, so the endpoint cannot be used to probe for
// registered addresses.
func (s *AuthService) RequestPasswordReset(ctx context.Context, rawEmail string) error {
	email, err := NormalizeEmail(rawEmail)
	if err != nil {
		return nil
	}
	var id string
	err = s.db.QueryRow(ctx, `SELECT id FROM users WHERE email = $1`, email).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := s.issueCode(ctx, id, email, purposeReset); err != nil && !errors.Is(err, ErrCodeCooldown) {
		return err
	}
	return nil
}

// ResetPassword sets a new password when the code matches. A successful reset
// also proves ownership of the address, so it verifies the email.
func (s *AuthService) ResetPassword(ctx context.Context, rawEmail, code, password string) error {
	email, err := NormalizeEmail(rawEmail)
	if err != nil {
		return ErrInvalidCode
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id string
	err = tx.QueryRow(ctx, `SELECT id FROM users WHERE email = $1`, email).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrInvalidCode
	}
	if err != nil {
		return err
	}
	checkErr := s.checkCode(ctx, tx, id, purposeReset, code)
	if checkErr != nil && !errors.Is(checkErr, ErrInvalidCode) {
		return checkErr
	}
	if checkErr == nil {
		if _, err := tx.Exec(ctx,
			`UPDATE users SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $1`,
			id, string(hash)); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return checkErr
}

// IsVerified reports whether the user has proven ownership of their email.
func (s *AuthService) IsVerified(ctx context.Context, userID string) (bool, error) {
	var ok bool
	err := s.db.QueryRow(ctx, `SELECT email_verified_at IS NOT NULL FROM users WHERE id = $1`, userID).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, ErrUserNotFound
	}
	return ok, err
}

// PurgeUnverified deletes accounts that never verified their email within
// UnverifiedAccountTTL, and spent or expired codes.
func (s *AuthService) PurgeUnverified(ctx context.Context) (int64, error) {
	if _, err := s.db.Exec(ctx,
		`DELETE FROM email_codes WHERE expires_at < NOW() - INTERVAL '1 day'`); err != nil {
		return 0, err
	}
	tag, err := s.db.Exec(ctx,
		`DELETE FROM users WHERE email_verified_at IS NULL AND created_at < $1`, time.Now().Add(-UnverifiedAccountTTL))
	return tag.RowsAffected(), err
}
