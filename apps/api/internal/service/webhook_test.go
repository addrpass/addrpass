package service

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestIsBlockedAddr(t *testing.T) {
	blocked := []string{
		"127.0.0.1", "127.8.8.8", "::1", // loopback
		"10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.10", "fd12:3456::1", // private
		"169.254.169.254", "169.254.0.1", "fe80::1", // link-local incl. cloud metadata
		"fd00:ec2::254",                 // AWS IPv6 metadata
		"100.64.0.1", "100.127.255.255", // CGNAT
		"0.0.0.0", "::", "0.1.2.3", // unspecified / this network
		"224.0.0.1", "ff02::1", // multicast
		"255.255.255.255", "240.0.0.1", // reserved / broadcast
		"::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", // v4-mapped
		"64:ff9b::7f00:1", "2002:7f00:1::", // NAT64 / 6to4 wrapping internal v4
		"192.0.2.1", "198.18.0.1",
	}
	for _, s := range blocked {
		if !isBlockedAddr(netip.MustParseAddr(s)) {
			t.Errorf("%s should be blocked", s)
		}
	}
	allowed := []string{"1.1.1.1", "8.8.8.8", "93.184.216.34", "100.63.255.255", "100.128.0.1", "172.32.0.1", "2606:4700:4700::1111"}
	for _, s := range allowed {
		if isBlockedAddr(netip.MustParseAddr(s)) {
			t.Errorf("%s should be allowed", s)
		}
	}
	if !isBlockedAddr(netip.Addr{}) {
		t.Error("the zero address should be blocked")
	}
}

// The guard sits in the dialer, below URL validation and DNS: whatever name
// was resolved, a connection to an internal address is never opened.
func TestWebhookClientRefusesToDialInternalAddresses(t *testing.T) {
	reached := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))
	defer srv.Close()

	guarded := NewWebhookService(nil, WebhookOptions{AllowInsecureHTTP: true})
	// "localhost" goes through DNS resolution before the dial; srv.URL is the literal loopback IP.
	_, port, _ := splitHostPort(srv.URL)
	for _, target := range []string{srv.URL, "http://localhost:" + port} {
		resp, err := guarded.client.Get(target)
		if err == nil {
			resp.Body.Close()
			t.Fatalf("%s: request to a loopback listener succeeded", target)
		}
		if !errors.Is(err, ErrWebhookBlockedAddr) {
			t.Fatalf("%s: expected ErrWebhookBlockedAddr, got %v", target, err)
		}
	}
	if reached {
		t.Fatal("the loopback listener was reached")
	}

	// Redirects are not followed, so a public URL cannot bounce the request inward.
	open := NewWebhookService(nil, WebhookOptions{AllowInsecureHTTP: true, AllowPrivateNetworks: true})
	redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, srv.URL, http.StatusFound)
	}))
	defer redirector.Close()
	resp, err := open.client.Get(redirector.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound || reached {
		t.Fatalf("redirect was followed (status %d, reached=%v)", resp.StatusCode, reached)
	}
}

func splitHostPort(rawURL string) (string, string, error) {
	// rawURL is "http://127.0.0.1:PORT"
	const prefix = "http://"
	hostport := rawURL[len(prefix):]
	for i := len(hostport) - 1; i >= 0; i-- {
		if hostport[i] == ':' {
			return hostport[:i], hostport[i+1:], nil
		}
	}
	return hostport, "", errors.New("no port")
}

func TestValidateWebhookURL(t *testing.T) {
	prod := NewWebhookService(nil, WebhookOptions{})
	dev := NewWebhookService(nil, WebhookOptions{AllowInsecureHTTP: true})

	if err := prod.ValidateURL("https://hooks.example.com/a"); err != nil {
		t.Fatalf("valid https url rejected: %v", err)
	}
	if err := prod.ValidateURL("http://hooks.example.com/a"); !errors.Is(err, ErrWebhookInvalidURL) {
		t.Fatalf("http must be rejected outside development, got %v", err)
	}
	if err := dev.ValidateURL("http://hooks.example.com/a"); err != nil {
		t.Fatalf("http should be allowed in development: %v", err)
	}
	// Development relaxes the scheme only, never the address guard.
	for _, u := range []string{"http://127.0.0.1:9000/a", "http://localhost/a", "http://169.254.169.254/latest/meta-data", "http://10.0.0.1/"} {
		if err := dev.ValidateURL(u); !errors.Is(err, ErrWebhookBlockedAddr) {
			t.Fatalf("%s: expected ErrWebhookBlockedAddr in development too, got %v", u, err)
		}
	}
}
