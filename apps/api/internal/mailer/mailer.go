// Package mailer sends the service's transactional email (verification and
// password-reset codes).
package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/mail"
	"time"
)

// Message is one plain-text email to one recipient.
type Message struct {
	To      string
	Subject string
	Text    string
}

// Mailer delivers a message or reports why it could not.
type Mailer interface {
	Send(ctx context.Context, m Message) error
}

// Log prints messages instead of sending them. Development only: it writes
// one-time codes to the server log.
type Log struct{}

func (Log) Send(_ context.Context, m Message) error {
	log.Printf("MAIL (not sent, development) to=%s subject=%q\n%s", m.To, m.Subject, m.Text)
	return nil
}

const scalewayEndpoint = "https://api.scaleway.com/transactional-email/v1alpha1/regions/%s/emails"

// Scaleway sends through Scaleway Transactional Email (EU).
type Scaleway struct {
	apiKey    string
	projectID string
	from      *mail.Address
	url       string
	client    *http.Client
}

// NewScaleway builds a sender. from is an RFC 5322 address such as
// "AddrPass <no-reply@addrpass.com>"; its domain must be verified in the
// Scaleway project.
func NewScaleway(apiKey, projectID, region, from string) (*Scaleway, error) {
	if apiKey == "" || projectID == "" {
		return nil, errors.New("scaleway email: API key and project id are required")
	}
	addr, err := mail.ParseAddress(from)
	if err != nil {
		return nil, fmt.Errorf("scaleway email: invalid from address: %w", err)
	}
	if region == "" {
		region = "fr-par"
	}
	return &Scaleway{
		apiKey:    apiKey,
		projectID: projectID,
		from:      addr,
		url:       fmt.Sprintf(scalewayEndpoint, region),
		client:    &http.Client{Timeout: 30 * time.Second},
	}, nil
}

type scalewayAddress struct {
	Email string `json:"email"`
	Name  string `json:"name,omitempty"`
}

// Send posts the message once. A timeout can mean the provider already
// accepted it, so an ambiguous send is never retried here.
func (s *Scaleway) Send(ctx context.Context, m Message) error {
	body, err := json.Marshal(map[string]any{
		"project_id": s.projectID,
		"from":       scalewayAddress{Email: s.from.Address, Name: s.from.Name},
		"to":         []scalewayAddress{{Email: m.To}},
		"subject":    m.Subject,
		"text":       m.Text,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Auth-Token", s.apiKey)

	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("scaleway email: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return fmt.Errorf("scaleway email: HTTP %d", resp.StatusCode)
	}
	var out struct {
		Emails []struct {
			ID string `json:"id"`
		} `json:"emails"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil || len(out.Emails) != 1 || out.Emails[0].ID == "" {
		return errors.New("scaleway email: response carried no message id")
	}
	return nil
}
