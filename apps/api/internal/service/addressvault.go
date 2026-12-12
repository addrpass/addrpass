package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/vault"
)

// ErrAddressNotEncrypted means a row carries no ciphertext. The column is
// NOT NULL, so this only guards against a broken read.
var ErrAddressNotEncrypted = errors.New("address has no ciphertext")

// querier is satisfied by both *pgxpool.Pool and pgx.Tx.
type querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// addressFields is the personal part of an address. It is serialized to JSON
// and sealed under the owner's data key; nothing in it is stored in plaintext.
type addressFields struct {
	Recipient string `json:"recipient,omitempty"`
	Line1     string `json:"line1"`
	Line2     string `json:"line2,omitempty"`
	City      string `json:"city"`
	State     string `json:"state,omitempty"`
	PostCode  string `json:"post_code"`
	Country   string `json:"country"`
	Phone     string `json:"phone,omitempty"`
}

func (f addressFields) apply(a *model.Address) {
	a.Recipient, a.Line1, a.Line2, a.City = f.Recipient, f.Line1, f.Line2, f.City
	a.State, a.PostCode, a.Country, a.Phone = f.State, f.PostCode, f.Country, f.Phone
}

// AddressVault seals and opens address fields with envelope encryption:
// ADDRESS_KEK wraps one data key per user, and that data key seals each address.
type AddressVault struct {
	db  *pgxpool.Pool
	kek []byte
}

func NewAddressVault(db *pgxpool.Pool, kek []byte) *AddressVault {
	return &AddressVault{db: db, kek: kek}
}

func userKeyAAD(userID string) []byte    { return []byte("addrpass:user-key:" + userID) }
func addressAAD(addressID string) []byte { return []byte("addrpass:address:" + addressID) }

// dataKey returns the user's unwrapped data key, creating it on first use.
func (v *AddressVault) dataKey(ctx context.Context, q querier, userID string) ([]byte, error) {
	var wrapped []byte
	err := q.QueryRow(ctx, `SELECT address_key FROM users WHERE id = $1`, userID).Scan(&wrapped)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUserNotFound
		}
		return nil, err
	}

	if wrapped == nil {
		fresh, err := vault.NewDataKey()
		if err != nil {
			return nil, err
		}
		freshWrapped, err := vault.WrapKey(v.kek, fresh, userKeyAAD(userID))
		if err != nil {
			return nil, err
		}
		// Only the first writer wins; everyone then reads the stored key back.
		if _, err := q.Exec(ctx,
			`UPDATE users SET address_key = $2 WHERE id = $1 AND address_key IS NULL`,
			userID, freshWrapped,
		); err != nil {
			return nil, err
		}
		if err := q.QueryRow(ctx, `SELECT address_key FROM users WHERE id = $1`, userID).Scan(&wrapped); err != nil {
			return nil, err
		}
	}

	key, err := vault.UnwrapKey(v.kek, wrapped, userKeyAAD(userID))
	if err != nil {
		return nil, fmt.Errorf("unwrap data key for user %s: %w", userID, err)
	}
	return key, nil
}

func sealAddressFields(key []byte, addressID string, f addressFields) ([]byte, error) {
	plain, err := json.Marshal(f)
	if err != nil {
		return nil, err
	}
	return vault.Seal(key, plain, addressAAD(addressID))
}

func openAddressFields(key []byte, addressID string, sealed []byte) (addressFields, error) {
	var f addressFields
	if sealed == nil {
		return f, ErrAddressNotEncrypted
	}
	plain, err := vault.Open(key, sealed, addressAAD(addressID))
	if err != nil {
		return f, fmt.Errorf("open address %s: %w", addressID, err)
	}
	if err := json.Unmarshal(plain, &f); err != nil {
		return f, fmt.Errorf("decode address %s: %w", addressID, err)
	}
	return f, nil
}

// load fetches and decrypts one address by id, using its owner's data key.
func (v *AddressVault) load(ctx context.Context, q querier, addressID string) (*model.Address, error) {
	var a model.Address
	var sealed []byte
	var createdAt, updatedAt time.Time
	err := q.QueryRow(ctx,
		`SELECT id, user_id, label, encrypted_fields, created_at, updated_at FROM addresses WHERE id = $1`,
		addressID,
	).Scan(&a.ID, &a.UserID, &a.Label, &sealed, &createdAt, &updatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrAddressNotFound
		}
		return nil, err
	}
	a.CreatedAt, a.UpdatedAt = createdAt, updatedAt

	key, err := v.dataKey(ctx, q, a.UserID)
	if err != nil {
		return nil, err
	}
	fields, err := openAddressFields(key, a.ID, sealed)
	if err != nil {
		return nil, err
	}
	fields.apply(&a)
	return &a, nil
}

// isInvalidInput reports whether err is Postgres rejecting a malformed value
// (for example a path parameter that is not a UUID).
func isInvalidInput(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "22P02"
}
