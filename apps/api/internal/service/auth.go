package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/addrpass/addrpass/apps/api/internal/mailer"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

const userTokenTTL = 7 * 24 * time.Hour

var (
	ErrEmailTaken   = errors.New("email already taken")
	ErrInvalidCreds = errors.New("invalid email or password")
	ErrUserNotFound = errors.New("user not found")
	// ErrWrongPassword is returned when a signed-in user fails to confirm a
	// sensitive change with their current password.
	ErrWrongPassword = errors.New("password is incorrect")
	// ErrDeleteBlocked is returned when an account cannot be removed yet,
	// because its subscription could not be ended.
	ErrDeleteBlocked = errors.New("account cannot be deleted yet")
)

type AuthService struct {
	db        *pgxpool.Pool
	jwtSecret string
	mail      mailer.Mailer
	// BeforeDelete runs after the password check and before an account is
	// removed. An error keeps the account.
	BeforeDelete func(ctx context.Context, userID string) error
}

func NewAuthService(db *pgxpool.Pool, jwtSecret string, mail mailer.Mailer) *AuthService {
	return &AuthService{db: db, jwtSecret: jwtSecret, mail: mail}
}

const userColumns = `id, email, name, email_verified_at IS NOT NULL, created_at, updated_at`

// Register creates an unverified account and mails its verification code.
// The returned token can only verify the email until that is done.
func (s *AuthService) Register(ctx context.Context, req model.RegisterRequest) (*model.AuthResponse, error) {
	email, err := NormalizeEmail(req.Email)
	if err != nil {
		return nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	var user model.User
	err = s.db.QueryRow(ctx,
		`INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)
		 RETURNING `+userColumns,
		email, string(hash), strings.TrimSpace(req.Name),
	).Scan(&user.ID, &user.Email, &user.Name, &user.EmailVerified, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if isDuplicateKey(err) {
			return nil, ErrEmailTaken
		}
		return nil, err
	}

	// The account exists even if the mail fails; the client can ask again.
	if err := s.issueCode(ctx, user.ID, user.Email, purposeVerify); err != nil {
		observability.Error(ctx, "register: verification email not sent", err)
	}

	signed, err := s.generateToken(user.ID)
	if err != nil {
		return nil, err
	}

	return &model.AuthResponse{Token: signed, User: user}, nil
}

func (s *AuthService) Login(ctx context.Context, req model.LoginRequest) (*model.AuthResponse, error) {
	var user model.User
	err := s.db.QueryRow(ctx,
		`SELECT id, email, password_hash, name, email_verified_at IS NOT NULL, created_at, updated_at FROM users WHERE email = $1`,
		strings.ToLower(strings.TrimSpace(req.Email)),
	).Scan(&user.ID, &user.Email, &user.PasswordHash, &user.Name, &user.EmailVerified, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidCreds
		}
		return nil, err
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		return nil, ErrInvalidCreds
	}

	signed, err := s.generateToken(user.ID)
	if err != nil {
		return nil, err
	}

	return &model.AuthResponse{Token: signed, User: user}, nil
}

func (s *AuthService) GetUser(ctx context.Context, userID string) (*model.User, error) {
	var user model.User
	err := s.db.QueryRow(ctx,
		`SELECT `+userColumns+` FROM users WHERE id = $1`,
		userID,
	).Scan(&user.ID, &user.Email, &user.Name, &user.EmailVerified, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, err
	}
	return &user, nil
}

// UpdateName changes the account's display name.
func (s *AuthService) UpdateName(ctx context.Context, userID, name string) (*model.User, error) {
	var user model.User
	err := s.db.QueryRow(ctx,
		`UPDATE users SET name = $2, updated_at = NOW() WHERE id = $1 RETURNING `+userColumns,
		userID, name,
	).Scan(&user.ID, &user.Email, &user.Name, &user.EmailVerified, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, err
	}
	return &user, nil
}

// checkPassword compares the password with the stored hash.
func (s *AuthService) checkPassword(ctx context.Context, userID, password string) error {
	var hash string
	err := s.db.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1`, userID).Scan(&hash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUserNotFound
		}
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil {
		return ErrWrongPassword
	}
	return nil
}

// ChangePassword replaces the password after confirming the current one.
func (s *AuthService) ChangePassword(ctx context.Context, userID, current, next string) error {
	if err := s.checkPassword(ctx, userID, current); err != nil {
		return err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(next), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(ctx,
		`UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`, userID, string(hash))
	return err
}

// DeleteAccount removes the user and everything they own, after confirming
// the password. Most of it follows from ON DELETE CASCADE on users
// (addresses, shares and their logs, delegations and labels, businesses with
// their API keys, OAuth apps and authorization codes, webhooks and their
// deliveries, usage records, email codes). The references that do not
// cascade are cleared first, in the same transaction:
//
//   - billing_events.user_id: the user's billing events are deleted.
//   - labels.business_id: labels the user's businesses created on other
//     people's shares are deleted; only that business could scan them.
//   - access_logs.business_id and shares.delegated_to_business_id on other
//     people's rows are set to NULL. Their audit trail keeps the entry and the
//     business name it recorded; a share created for the business stays with
//     its owner but no longer has a business that can resolve it.
func (s *AuthService) DeleteAccount(ctx context.Context, userID, password string) error {
	if err := s.checkPassword(ctx, userID, password); err != nil {
		return err
	}

	if s.BeforeDelete != nil {
		if err := s.BeforeDelete(ctx, userID); err != nil {
			return fmt.Errorf("%w: %v", ErrDeleteBlocked, err)
		}
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	const owned = `(SELECT id FROM businesses WHERE owner_id = $1)`
	for _, stmt := range []string{
		`DELETE FROM billing_events WHERE user_id = $1`,
		`DELETE FROM labels WHERE business_id IN ` + owned,
		`UPDATE access_logs SET business_id = NULL WHERE business_id IN ` + owned,
		`UPDATE shares SET delegated_to_business_id = NULL WHERE delegated_to_business_id IN ` + owned,
		// Passes other people issued in answer to this account's address
		// requests stay with them, revoked: nobody is left who may read them.
		`UPDATE shares SET active = FALSE WHERE grantee_user_id = $1`,
	} {
		if _, err := tx.Exec(ctx, stmt, userID); err != nil {
			return err
		}
	}
	tag, err := tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrUserNotFound
	}
	return tx.Commit(ctx)
}

func (s *AuthService) generateToken(userID string) (string, error) {
	return token.IssueUser(s.jwtSecret, userID, userTokenTTL)
}

func isDuplicateKey(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return containsString(msg, "duplicate key") || containsString(msg, "23505")
}

func containsString(s, substr string) bool {
	return len(s) >= len(substr) && searchString(s, substr)
}

func searchString(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}
