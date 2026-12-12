package vault

import (
	"bytes"
	"encoding/base64"
	"errors"
	"testing"
)

func mustKey(t *testing.T) []byte {
	t.Helper()
	k, err := NewDataKey()
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestSealOpenRoundTrip(t *testing.T) {
	key := mustKey(t)
	plain := []byte(`{"line1":"10 Vault St"}`)
	aad := []byte("address:1")

	sealed, err := Seal(key, plain, aad)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(sealed, []byte("Vault St")) {
		t.Fatal("ciphertext contains plaintext")
	}
	got, err := Open(key, sealed, aad)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	if !bytes.Equal(got, plain) {
		t.Fatalf("round trip mismatch: %q", got)
	}

	// Nonces are random: sealing twice never yields the same bytes.
	again, _ := Seal(key, plain, aad)
	if bytes.Equal(sealed, again) {
		t.Fatal("two seals produced identical output")
	}
}

func TestOpenWrongKeyFails(t *testing.T) {
	sealed, _ := Seal(mustKey(t), []byte("secret"), []byte("aad"))
	if _, err := Open(mustKey(t), sealed, []byte("aad")); !errors.Is(err, ErrDecrypt) {
		t.Fatalf("expected ErrDecrypt, got %v", err)
	}
}

func TestOpenTamperedCiphertextFails(t *testing.T) {
	key := mustKey(t)
	sealed, _ := Seal(key, []byte("secret"), []byte("aad"))
	for _, i := range []int{0, 1, 13, len(sealed) - 1} {
		tampered := append([]byte(nil), sealed...)
		tampered[i] ^= 0x01
		if _, err := Open(key, tampered, []byte("aad")); !errors.Is(err, ErrDecrypt) {
			t.Fatalf("byte %d flipped: expected ErrDecrypt, got %v", i, err)
		}
	}
	if _, err := Open(key, sealed[:10], []byte("aad")); !errors.Is(err, ErrDecrypt) {
		t.Fatalf("truncated: expected ErrDecrypt, got %v", err)
	}
}

func TestOpenWrongAADFails(t *testing.T) {
	key := mustKey(t)
	sealed, _ := Seal(key, []byte("secret"), []byte("address:1"))
	if _, err := Open(key, sealed, []byte("address:2")); !errors.Is(err, ErrDecrypt) {
		t.Fatalf("expected ErrDecrypt, got %v", err)
	}
}

func TestWrapUnwrapKey(t *testing.T) {
	kek, dataKey := mustKey(t), mustKey(t)
	wrapped, err := WrapKey(kek, dataKey, []byte("user:1"))
	if err != nil {
		t.Fatal(err)
	}
	got, err := UnwrapKey(kek, wrapped, []byte("user:1"))
	if err != nil || !bytes.Equal(got, dataKey) {
		t.Fatalf("unwrap mismatch: %v", err)
	}
	if _, err := UnwrapKey(mustKey(t), wrapped, []byte("user:1")); !errors.Is(err, ErrDecrypt) {
		t.Fatalf("wrong KEK: expected ErrDecrypt, got %v", err)
	}
	if _, err := UnwrapKey(kek, wrapped, []byte("user:2")); !errors.Is(err, ErrDecrypt) {
		t.Fatalf("wrong user: expected ErrDecrypt, got %v", err)
	}
	if _, err := WrapKey(kek, []byte("short"), nil); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("short data key: expected ErrInvalidKey, got %v", err)
	}
}

func TestParseKEK(t *testing.T) {
	raw := mustKey(t)
	for _, enc := range []*base64.Encoding{base64.StdEncoding, base64.RawURLEncoding} {
		got, err := ParseKEK(" " + enc.EncodeToString(raw) + "\n")
		if err != nil || !bytes.Equal(got, raw) {
			t.Fatalf("parse failed: %v", err)
		}
	}
	if _, err := ParseKEK(base64.StdEncoding.EncodeToString([]byte("too short"))); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("expected ErrInvalidKey, got %v", err)
	}
	if _, err := ParseKEK("not base64 !!"); err == nil {
		t.Fatal("expected error for invalid base64")
	}
	if _, err := Seal([]byte("short"), nil, nil); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("expected ErrInvalidKey, got %v", err)
	}
}
