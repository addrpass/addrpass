package mailer

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestScalewaySendsOneMessage(t *testing.T) {
	var got map[string]any
	var token string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token = r.Header.Get("X-Auth-Token")
		b, _ := io.ReadAll(r.Body)
		json.Unmarshal(b, &got)
		w.Write([]byte(`{"emails":[{"id":"abc"}]}`))
	}))
	defer srv.Close()

	s, err := NewScaleway("key", "proj", "fr-par", "AddrPass <no-reply@addrpass.com>")
	if err != nil {
		t.Fatal(err)
	}
	s.url = srv.URL
	if err := s.Send(context.Background(), Message{To: "a@example.com", Subject: "Code", Text: "123456"}); err != nil {
		t.Fatal(err)
	}
	if token != "key" || got["project_id"] != "proj" || got["text"] != "123456" {
		t.Fatalf("unexpected request: token=%q body=%v", token, got)
	}
	from := got["from"].(map[string]any)
	if from["email"] != "no-reply@addrpass.com" || from["name"] != "AddrPass" {
		t.Fatalf("from not split into name and email: %v", from)
	}
}

func TestScalewayReportsFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer srv.Close()
	s, _ := NewScaleway("key", "proj", "", "no-reply@addrpass.com")
	s.url = srv.URL
	if err := s.Send(context.Background(), Message{To: "a@example.com"}); err == nil {
		t.Fatal("expected an error for HTTP 403")
	}
}

func TestNewScalewayValidates(t *testing.T) {
	if _, err := NewScaleway("", "proj", "", "a@b.co"); err == nil {
		t.Fatal("missing key accepted")
	}
	if _, err := NewScaleway("key", "proj", "", "not an address"); err == nil {
		t.Fatal("invalid from accepted")
	}
}
