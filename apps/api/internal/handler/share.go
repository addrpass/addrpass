package handler

import (
	"errors"
	"net/http"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/go-chi/chi/v5"
	qrcode "github.com/skip2/go-qrcode"

	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/service"
	"github.com/addrpass/addrpass/apps/api/internal/token"
)

// PinHeader carries the share PIN on resolve requests. The PIN is never
// accepted in the URL, where it would end up in logs, history and referrers.
const PinHeader = "X-AddrPass-Pin"

type ShareHandler struct {
	shares    *service.ShareService
	webhooks  *service.WebhookService
	webURL    string
	jwtSecret string
}

func NewShareHandler(shares *service.ShareService, webhooks *service.WebhookService, jwtSecret string) *ShareHandler {
	return &ShareHandler{shares: shares, webhooks: webhooks, webURL: "https://addrpass.com", jwtSecret: jwtSecret}
}

func (h *ShareHandler) Create(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())

	var req model.CreateShareRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.AddressID == "" {
		writeError(w, http.StatusBadRequest, "address_id is required")
		return
	}

	share, err := h.shares.Create(r.Context(), userID, req)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrAddressNotFound):
			writeError(w, http.StatusNotFound, "address not found")
		case errors.Is(err, service.ErrInvalidPinFormat):
			writeError(w, http.StatusBadRequest, "pin must be between 4 and 64 characters")
		case errors.Is(err, service.ErrInvalidShare):
			writeError(w, http.StatusBadRequest, "invalid access_type or scope")
		case errors.Is(err, service.ErrShareLimit):
			writeError(w, http.StatusPaymentRequired, "pass limit reached for your plan")
		default:
			writeError(w, http.StatusInternalServerError, "failed to create share")
		}
		return
	}

	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"share": share,
		"url":   h.webURL + "/resolve?t=" + share.Token,
	})
}

func (h *ShareHandler) List(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())

	shares, err := h.shares.List(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list shares")
		return
	}

	writeJSON(w, http.StatusOK, shares)
}

func (h *ShareHandler) Revoke(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	shareID := chi.URLParam(r, "id")

	err := h.shares.Revoke(r.Context(), userID, shareID)
	if err != nil {
		if errors.Is(err, service.ErrShareNotFound) {
			writeError(w, http.StatusNotFound, "share not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to revoke share")
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}

func (h *ShareHandler) Delete(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	shareID := chi.URLParam(r, "id")

	err := h.shares.Delete(r.Context(), userID, shareID)
	if err != nil {
		if errors.Is(err, service.ErrShareNotFound) {
			writeError(w, http.StatusNotFound, "share not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to delete share")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *ShareHandler) Resolve(w http.ResponseWriter, r *http.Request) {
	ip := middleware.ClientIP(r)
	userAgent := r.Header.Get("User-Agent")

	// A valid business token identifies the caller; anything else is anonymous.
	business, _ := token.ParseBusiness(h.jwtSecret, token.Bearer(r))

	result, err := h.shares.Resolve(r.Context(), service.ResolveRequest{
		Token:     chi.URLParam(r, "token"),
		Pin:       r.Header.Get(PinHeader),
		IP:        ip,
		UserAgent: userAgent,
		Business:  business,
	})
	if err != nil {
		switch {
		case errors.Is(err, service.ErrShareNotFound):
			writeError(w, http.StatusNotFound, "share not found")
		case errors.Is(err, service.ErrShareExpired):
			writeError(w, http.StatusGone, "share has expired")
		case errors.Is(err, service.ErrShareRevoked):
			writeError(w, http.StatusGone, "share has been revoked")
		case errors.Is(err, service.ErrMaxAccesses):
			writeError(w, http.StatusGone, "maximum accesses reached")
		case errors.Is(err, service.ErrInvalidPin):
			writeError(w, http.StatusForbidden, "invalid pin")
		case errors.Is(err, service.ErrShareAuthRequired):
			writeError(w, http.StatusUnauthorized, "this share requires business authentication")
		case errors.Is(err, service.ErrNotDelegated):
			writeError(w, http.StatusForbidden, "business is not delegated for this share")
		case errors.Is(err, service.ErrDelegationExpired):
			writeError(w, http.StatusGone, "delegation has expired")
		case errors.Is(err, service.ErrDelegationMaxHits):
			writeError(w, http.StatusGone, "delegation maximum accesses reached")
		case errors.Is(err, service.ErrResolutionLimit):
			writeError(w, http.StatusPaymentRequired, "resolution limit reached — upgrade your plan at addrpass.com/pricing")
		default:
			observability.Error(r.Context(), "resolve", err)
			writeError(w, http.StatusInternalServerError, "failed to resolve share")
		}
		return
	}

	businessName := ""
	if business != nil {
		businessName = business.Name
	}
	h.webhooks.Dispatch(result.OwnerID, model.WebhookEventAccess, model.AccessEvent{
		ShareID:      result.ShareID,
		Token:        result.Token,
		IP:           ip,
		UserAgent:    userAgent,
		BusinessName: businessName,
		Scope:        string(result.Scope),
	})

	// Addresses must never be cached by intermediaries.
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, model.ResolveResponse{
		Address: result.Address,
		Scope:   string(result.Scope),
	})
}

func (h *ShareHandler) QRCode(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	url := h.webURL + "/resolve?t=" + token

	png, err := qrcode.Encode(url, qrcode.Medium, 512)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate QR code")
		return
	}

	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(png)
}

func (h *ShareHandler) AccessLogs(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	shareID := chi.URLParam(r, "id")

	logs, err := h.shares.GetAccessLogs(r.Context(), userID, shareID)
	if err != nil {
		if errors.Is(err, service.ErrShareNotFound) {
			writeError(w, http.StatusNotFound, "share not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to get access logs")
		return
	}

	writeJSON(w, http.StatusOK, logs)
}

// Activity — the caller's most recent access log entries across all shares.
// GET /api/v1/activity?limit=N
func (h *ShareHandler) Activity(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())

	entries, err := h.shares.ListActivity(r.Context(), userID, queryLimit(r, 50, 200))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to get activity")
		return
	}

	writeJSON(w, http.StatusOK, entries)
}
