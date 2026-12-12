package token

import (
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const secret = "unit-test-secret"

func TestUserAndBusinessTokensAreNotInterchangeable(t *testing.T) {
	userTok, err := IssueUser(secret, "user-1", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	bizTok, err := IssueBusiness(secret, Business{ID: "biz-1", Name: "Carrier", Scopes: []string{"zone"}}, time.Hour)
	if err != nil {
		t.Fatal(err)
	}

	if id, err := ParseUser(secret, userTok); err != nil || id != "user-1" {
		t.Fatalf("user token rejected: %v", err)
	}
	b, err := ParseBusiness(secret, bizTok)
	if err != nil || b.ID != "biz-1" || b.Name != "Carrier" || len(b.Scopes) != 1 {
		t.Fatalf("business token rejected: %v %+v", err, b)
	}

	if _, err := ParseUser(secret, bizTok); err == nil {
		t.Fatal("business token accepted as user token")
	}
	if _, err := ParseBusiness(secret, userTok); err == nil {
		t.Fatal("user token accepted as business token")
	}
}

func TestParseRejectsForgedAndLegacyTokens(t *testing.T) {
	now := time.Now()
	sign := func(method jwt.SigningMethod, key interface{}, claims jwt.MapClaims) string {
		s, err := jwt.NewWithClaims(method, claims).SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	exp := now.Add(time.Hour).Unix()

	cases := map[string]string{
		"legacy token without audience": sign(jwt.SigningMethodHS256, []byte(secret), jwt.MapClaims{"sub": "u", "exp": exp}),
		"user audience, business type":  sign(jwt.SigningMethodHS256, []byte(secret), jwt.MapClaims{"sub": "u", "aud": AudienceUser, "type": TypeBusiness, "exp": exp}),
		"business audience, user type":  sign(jwt.SigningMethodHS256, []byte(secret), jwt.MapClaims{"sub": "u", "aud": AudienceBusiness, "type": TypeUser, "exp": exp}),
		"wrong secret":                  sign(jwt.SigningMethodHS256, []byte("other"), jwt.MapClaims{"sub": "u", "aud": AudienceUser, "type": TypeUser, "exp": exp}),
		"wrong algorithm":               sign(jwt.SigningMethodHS512, []byte(secret), jwt.MapClaims{"sub": "u", "aud": AudienceUser, "type": TypeUser, "exp": exp}),
		"alg none":                      sign(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, jwt.MapClaims{"sub": "u", "aud": AudienceUser, "type": TypeUser, "exp": exp}),
		"expired":                       sign(jwt.SigningMethodHS256, []byte(secret), jwt.MapClaims{"sub": "u", "aud": AudienceUser, "type": TypeUser, "exp": now.Add(-time.Minute).Unix()}),
		"no expiry":                     sign(jwt.SigningMethodHS256, []byte(secret), jwt.MapClaims{"sub": "u", "aud": AudienceUser, "type": TypeUser}),
		"empty subject":                 sign(jwt.SigningMethodHS256, []byte(secret), jwt.MapClaims{"sub": "", "aud": AudienceUser, "type": TypeUser, "exp": exp}),
		"empty":                         "",
	}
	for name, tok := range cases {
		if _, err := ParseUser(secret, tok); err == nil {
			t.Errorf("%s: accepted as user token", name)
		}
		if _, err := ParseBusiness(secret, tok); err == nil {
			t.Errorf("%s: accepted as business token", name)
		}
	}
}
