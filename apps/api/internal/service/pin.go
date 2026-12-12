package service

import "golang.org/x/crypto/bcrypt"

// Share PINs are short, so they are stored only as bcrypt hashes and the
// resolve endpoint is rate limited. maxPinLength stays below bcrypt's 72-byte
// input limit.

func hashPin(pin string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(pin), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(h), nil
}

func verifyPin(hash, pin string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pin)) == nil
}
