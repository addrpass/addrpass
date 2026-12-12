package middleware

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
)

// ClientIP returns the address of the client that made the request.
//
// The TCP peer (RemoteAddr) is the only thing a client cannot forge, so it is
// the answer unless the peer is a reverse proxy we run ourselves: production
// sits behind Caddy on the same host, which reaches the API over loopback or
// the Docker bridge. Only in that case is X-Forwarded-For consulted, and only
// its right-most entry — the one appended by our proxy. Everything to the
// left of it is client-supplied and ignored.
func ClientIP(r *http.Request) string {
	peer := peerIP(r.RemoteAddr)
	addr, err := netip.ParseAddr(peer)
	if err != nil || !isTrustedProxy(addr) {
		return peer
	}

	values := r.Header.Values("X-Forwarded-For")
	if len(values) == 0 {
		return peer
	}
	entries := strings.Split(values[len(values)-1], ",")
	last := strings.TrimSpace(entries[len(entries)-1])
	if host, _, err := net.SplitHostPort(last); err == nil {
		last = host
	}
	fwd, err := netip.ParseAddr(strings.Trim(last, "[]"))
	if err != nil {
		return peer
	}
	return fwd.Unmap().String()
}

func peerIP(remoteAddr string) string {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		return remoteAddr
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		return addr.Unmap().WithZone("").String()
	}
	return host
}

func isTrustedProxy(addr netip.Addr) bool {
	addr = addr.Unmap()
	return addr.IsLoopback() || addr.IsPrivate()
}
