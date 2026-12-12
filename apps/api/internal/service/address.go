package service

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/addrpass/addrpass/apps/api/internal/model"
)

var (
	ErrAddressNotFound = errors.New("address not found")
	ErrAddressInvalid  = errors.New("line1, city, post_code, and country are required")
	ErrNotOwner        = errors.New("not the owner of this address")
)

type AddressService struct {
	db    *pgxpool.Pool
	vault *AddressVault
}

func NewAddressService(db *pgxpool.Pool, vault *AddressVault) *AddressService {
	return &AddressService{db: db, vault: vault}
}

func (s *AddressService) Create(ctx context.Context, userID string, req model.CreateAddressRequest) (*model.Address, error) {
	fields := addressFields{
		Recipient: req.Recipient,
		Line1:     req.Line1,
		Line2:     req.Line2,
		City:      req.City,
		State:     req.State,
		PostCode:  req.PostCode,
		Country:   req.Country,
		Phone:     req.Phone,
	}

	// The allowance check and the insert share a transaction that holds the
	// user row, so concurrent requests cannot slip past the plan limit.
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err := addressAllowance(ctx, tx, userID, true); err != nil {
		return nil, err
	}

	key, err := s.vault.dataKey(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	// The id is fixed before the insert because it is bound into the ciphertext.
	addr := model.Address{ID: uuid.NewString(), UserID: userID, Label: req.Label}
	sealed, err := sealAddressFields(key, addr.ID, fields)
	if err != nil {
		return nil, err
	}

	err = tx.QueryRow(ctx,
		`INSERT INTO addresses (id, user_id, label, encrypted_fields)
		 VALUES ($1, $2, $3, $4)
		 RETURNING created_at, updated_at`,
		addr.ID, userID, req.Label, sealed,
	).Scan(&addr.CreatedAt, &addr.UpdatedAt)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	fields.apply(&addr)
	return &addr, nil
}

func (s *AddressService) List(ctx context.Context, userID string) ([]model.Address, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, user_id, label, encrypted_fields, created_at, updated_at
		 FROM addresses WHERE user_id = $1 ORDER BY created_at DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type row struct {
		addr   model.Address
		sealed []byte
	}
	var sealedRows []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.addr.ID, &r.addr.UserID, &r.addr.Label, &r.sealed, &r.addr.CreatedAt, &r.addr.UpdatedAt); err != nil {
			return nil, err
		}
		sealedRows = append(sealedRows, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()

	addresses := []model.Address{}
	if len(sealedRows) == 0 {
		return addresses, nil
	}
	key, err := s.vault.dataKey(ctx, s.db, userID)
	if err != nil {
		return nil, err
	}
	for _, r := range sealedRows {
		fields, err := openAddressFields(key, r.addr.ID, r.sealed)
		if err != nil {
			return nil, err
		}
		fields.apply(&r.addr)
		addresses = append(addresses, r.addr)
	}
	return addresses, nil
}

func (s *AddressService) Get(ctx context.Context, userID, addressID string) (*model.Address, error) {
	return s.get(ctx, s.db, userID, addressID, false)
}

func (s *AddressService) get(ctx context.Context, q querier, userID, addressID string, forUpdate bool) (*model.Address, error) {
	query := `SELECT id, user_id, label, encrypted_fields, created_at, updated_at
		 FROM addresses WHERE id = $1 AND user_id = $2`
	if forUpdate {
		query += ` FOR UPDATE`
	}
	var addr model.Address
	var sealed []byte
	err := q.QueryRow(ctx, query, addressID, userID).
		Scan(&addr.ID, &addr.UserID, &addr.Label, &sealed, &addr.CreatedAt, &addr.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || isInvalidInput(err) {
			return nil, ErrAddressNotFound
		}
		return nil, err
	}
	key, err := s.vault.dataKey(ctx, q, userID)
	if err != nil {
		return nil, err
	}
	fields, err := openAddressFields(key, addr.ID, sealed)
	if err != nil {
		return nil, err
	}
	fields.apply(&addr)
	return &addr, nil
}

func (s *AddressService) Update(ctx context.Context, userID, addressID string, req model.UpdateAddressRequest) (*model.Address, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// Read, patch and re-seal under a row lock so concurrent updates do not
	// overwrite each other's fields.
	addr, err := s.get(ctx, tx, userID, addressID, true)
	if err != nil {
		return nil, err
	}

	set := func(dst *string, src *string) {
		if src != nil {
			*dst = *src
		}
	}
	set(&addr.Label, req.Label)
	fields := addressFields{
		Recipient: addr.Recipient, Line1: addr.Line1, Line2: addr.Line2, City: addr.City,
		State: addr.State, PostCode: addr.PostCode, Country: addr.Country, Phone: addr.Phone,
	}
	set(&fields.Recipient, req.Recipient)
	set(&fields.Line1, req.Line1)
	set(&fields.Line2, req.Line2)
	set(&fields.City, req.City)
	set(&fields.State, req.State)
	set(&fields.PostCode, req.PostCode)
	set(&fields.Country, req.Country)
	set(&fields.Phone, req.Phone)
	if fields.Line1 == "" || fields.City == "" || fields.PostCode == "" || fields.Country == "" {
		return nil, ErrAddressInvalid
	}

	key, err := s.vault.dataKey(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	sealed, err := sealAddressFields(key, addr.ID, fields)
	if err != nil {
		return nil, err
	}

	err = tx.QueryRow(ctx,
		`UPDATE addresses SET label = $3, encrypted_fields = $4, updated_at = $5
		 WHERE id = $1 AND user_id = $2
		 RETURNING updated_at`,
		addressID, userID, addr.Label, sealed, time.Now(),
	).Scan(&addr.UpdatedAt)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	fields.apply(addr)
	return addr, nil
}

func (s *AddressService) Delete(ctx context.Context, userID, addressID string) error {
	result, err := s.db.Exec(ctx,
		`DELETE FROM addresses WHERE id = $1 AND user_id = $2`,
		addressID, userID,
	)
	if err != nil {
		if isInvalidInput(err) {
			return ErrAddressNotFound
		}
		return err
	}
	if result.RowsAffected() == 0 {
		return ErrAddressNotFound
	}
	return nil
}
