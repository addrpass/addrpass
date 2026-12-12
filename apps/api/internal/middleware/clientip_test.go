package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestClientIP(t *testing.T) {
	cases := []struct {
		name       string
		remoteAddr string
		xff        []string
		want       string
	}{
		{"public peer, no header", "203.0.113.7:4444", nil, "203.0.113.7"},
		{"public peer ignores forged header", "203.0.113.7:4444", []string{"1.2.3.4"}, "203.0.113.7"},
		{"loopback proxy uses header", "127.0.0.1:5555", []string{"198.51.100.9"}, "198.51.100.9"},
		{"loopback proxy takes right-most entry", "127.0.0.1:5555", []string{"1.2.3.4, 198.51.100.9"}, "198.51.100.9"},
		{"right-most across repeated headers", "127.0.0.1:5555", []string{"1.2.3.4", "6.6.6.6, 198.51.100.9"}, "198.51.100.9"},
		{"docker bridge proxy uses header", "172.18.0.1:5555", []string{"198.51.100.9"}, "198.51.100.9"},
		{"ipv6 loopback proxy", "[::1]:5555", []string{"2001:db8::1"}, "2001:db8::1"},
		{"proxy without header falls back to peer", "127.0.0.1:5555", nil, "127.0.0.1"},
		{"proxy with garbage header falls back to peer", "127.0.0.1:5555", []string{"not-an-ip"}, "127.0.0.1"},
		{"ipv4-mapped public peer is not trusted", "[::ffff:203.0.113.7]:1", []string{"1.2.3.4"}, "203.0.113.7"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := httptest.NewRequest("GET", "/", nil)
			r.RemoteAddr = c.remoteAddr
			for _, v := range c.xff {
				r.Header.Add("X-Forwarded-For", v)
			}
			if got := ClientIP(r); got != c.want {
				t.Fatalf("ClientIP = %q, want %q", got, c.want)
			}
		})
	}
}

// A client cannot escape the rate limit by rotating X-Forwarded-For.
func TestRateLimiterIgnoresSpoofedForwardedFor(t *testing.T) {
	rl := NewRateLimiter(2, time.Minute)
	h := rl.Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) }))

	codes := []int{}
	for i := 0; i < 4; i++ {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = "203.0.113.7:4444"
		r.Header.Set("X-Forwarded-For", string(rune('1'+i))+".1.1.1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		codes = append(codes, w.Code)
	}
	want := []int{200, 200, 429, 429}
	for i := range want {
		if codes[i] != want[i] {
			t.Fatalf("request %d: got %d, want %d (all: %v)", i+1, codes[i], want[i], codes)
		}
	}

	// Behind the trusted proxy, distinct real clients get distinct buckets.
	for _, client := range []string{"198.51.100.1", "198.51.100.2", "198.51.100.3"} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = "127.0.0.1:9999"
		r.Header.Set("X-Forwarded-For", client)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("client %s behind proxy: got %d", client, w.Code)
		}
	}
}
