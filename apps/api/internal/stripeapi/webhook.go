package stripeapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// SignatureHeader carries Stripe's signature of a webhook body.
const SignatureHeader = "Stripe-Signature"

// SignatureTolerance is how old a signed event may be. It bounds how long a
// captured request can be replayed.
const SignatureTolerance = 5 * time.Minute

// ErrBadSignature means the body was not signed with the endpoint's secret,
// or the signature is too old.
var ErrBadSignature = errors.New("stripe: webhook signature does not match")

// Event is a webhook event. Object is the raw data.object.
type Event struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Livemode bool   `json:"livemode"`
	Data     struct {
		Object json.RawMessage `json:"object"`
	} `json:"data"`
}

// Sign returns the header value Stripe would send for the body at that time.
// The stand-in Stripe of the tests uses it.
func Sign(payload []byte, secret string, at time.Time) string {
	ts := strconv.FormatInt(at.Unix(), 10)
	return "t=" + ts + ",v1=" + signature(ts, payload, secret)
}

func signature(ts string, payload []byte, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts))
	mac.Write([]byte("."))
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

// ParseEvent checks the signature of a webhook body and decodes it.
func ParseEvent(payload []byte, header, secret string, now time.Time) (*Event, error) {
	if secret == "" {
		return nil, errors.New("stripe: no webhook secret configured")
	}
	var ts string
	var candidates []string
	for _, part := range strings.Split(header, ",") {
		k, v, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok {
			continue
		}
		switch k {
		case "t":
			ts = v
		case "v1":
			candidates = append(candidates, v)
		}
	}
	sent, err := strconv.ParseInt(ts, 10, 64)
	if err != nil || len(candidates) == 0 {
		return nil, ErrBadSignature
	}
	want := []byte(signature(ts, payload, secret))
	matched := false
	for _, c := range candidates {
		if hmac.Equal(want, []byte(c)) {
			matched = true
		}
	}
	if !matched {
		return nil, ErrBadSignature
	}
	if age := now.Sub(time.Unix(sent, 0)); age > SignatureTolerance || age < -SignatureTolerance {
		return nil, ErrBadSignature
	}
	var ev Event
	if err := json.Unmarshal(payload, &ev); err != nil {
		return nil, fmt.Errorf("stripe: webhook body: %w", err)
	}
	if ev.ID == "" || ev.Type == "" {
		return nil, errors.New("stripe: webhook body is not an event")
	}
	return &ev, nil
}
