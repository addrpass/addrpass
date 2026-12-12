// Package vault implements the envelope encryption used for the address vault.
//
// A key-encryption key (KEK) supplied by the environment wraps one random
// data key per user; each address is sealed under its owner's data key.
// Everything is AES-256-GCM. Sealed values are laid out as
//
//	version (1 byte) || nonce (12 bytes) || ciphertext+tag
//
// and are bound to their row through additional authenticated data, so a
// ciphertext copied onto another row fails to open.
package vault

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
)

// KeySize is the size in bytes of every key handled by this package.
const KeySize = 32

const formatV1 byte = 1

var (
	ErrInvalidKey = errors.New("vault: key must be 32 bytes")
	ErrDecrypt    = errors.New("vault: decryption failed")
)

// ParseKEK decodes a base64 (standard or URL alphabet, padded or not) 32-byte key.
func ParseKEK(encoded string) ([]byte, error) {
	encoded = strings.TrimSpace(encoded)
	encodings := []*base64.Encoding{
		base64.StdEncoding, base64.RawStdEncoding, base64.URLEncoding, base64.RawURLEncoding,
	}
	for _, enc := range encodings {
		key, err := enc.DecodeString(encoded)
		if err != nil {
			continue
		}
		if len(key) != KeySize {
			return nil, fmt.Errorf("%w (got %d)", ErrInvalidKey, len(key))
		}
		return key, nil
	}
	return nil, errors.New("vault: key is not valid base64")
}

// NewDataKey returns a fresh random 32-byte data key.
func NewDataKey() ([]byte, error) {
	key := make([]byte, KeySize)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	return key, nil
}

func newGCM(key []byte) (cipher.AEAD, error) {
	if len(key) != KeySize {
		return nil, ErrInvalidKey
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// Seal encrypts plaintext under key, binding it to aad.
func Seal(key, plaintext, aad []byte) ([]byte, error) {
	gcm, err := newGCM(key)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	out := make([]byte, 0, 1+len(nonce)+len(plaintext)+gcm.Overhead())
	out = append(out, formatV1)
	out = append(out, nonce...)
	return gcm.Seal(out, nonce, plaintext, aad), nil
}

// Open decrypts a value produced by Seal. It fails with ErrDecrypt when the
// key, the ciphertext or the aad do not match what was sealed.
func Open(key, sealed, aad []byte) ([]byte, error) {
	gcm, err := newGCM(key)
	if err != nil {
		return nil, err
	}
	if len(sealed) < 1+gcm.NonceSize()+gcm.Overhead() || sealed[0] != formatV1 {
		return nil, ErrDecrypt
	}
	nonce := sealed[1 : 1+gcm.NonceSize()]
	plaintext, err := gcm.Open(nil, nonce, sealed[1+gcm.NonceSize():], aad)
	if err != nil {
		return nil, ErrDecrypt
	}
	return plaintext, nil
}

// WrapKey seals a data key under the KEK.
func WrapKey(kek, dataKey, aad []byte) ([]byte, error) {
	if len(dataKey) != KeySize {
		return nil, ErrInvalidKey
	}
	return Seal(kek, dataKey, aad)
}

// UnwrapKey opens a data key sealed by WrapKey.
func UnwrapKey(kek, wrapped, aad []byte) ([]byte, error) {
	key, err := Open(kek, wrapped, aad)
	if err != nil {
		return nil, err
	}
	if len(key) != KeySize {
		return nil, ErrDecrypt
	}
	return key, nil
}
