package handler

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/service"
)

type WebhookHandler struct {
	webhooks *service.WebhookService
}

func NewWebhookHandler(webhooks *service.WebhookService) *WebhookHandler {
	return &WebhookHandler{webhooks: webhooks}
}

func (h *WebhookHandler) Create(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())

	var req model.CreateWebhookRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.URL == "" {
		writeError(w, http.StatusBadRequest, "url is required")
		return
	}

	wh, err := h.webhooks.Create(r.Context(), userID, req)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrWebhookBlockedAddr):
			writeError(w, http.StatusBadRequest, "webhook url must point to a public address")
		case errors.Is(err, service.ErrWebhookInvalidURL):
			writeError(w, http.StatusBadRequest, "webhook url must be a valid https url")
		case errors.Is(err, service.ErrWebhookInvalidEvent):
			writeError(w, http.StatusBadRequest, "unknown event; supported events: access, scan, delivered")
		default:
			writeError(w, http.StatusInternalServerError, "failed to create webhook")
		}
		return
	}

	writeJSON(w, http.StatusCreated, wh)
}

func (h *WebhookHandler) List(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())

	webhooks, err := h.webhooks.List(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list webhooks")
		return
	}

	writeJSON(w, http.StatusOK, webhooks)
}

func (h *WebhookHandler) Delete(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	webhookID := chi.URLParam(r, "id")

	err := h.webhooks.Delete(r.Context(), userID, webhookID)
	if err != nil {
		if errors.Is(err, service.ErrWebhookNotFound) {
			writeError(w, http.StatusNotFound, "webhook not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to delete webhook")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// Deliveries — recent delivery attempts of one of the caller's webhooks.
// GET /api/v1/webhooks/{id}/deliveries?limit=N
func (h *WebhookHandler) Deliveries(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	webhookID := chi.URLParam(r, "id")

	deliveries, err := h.webhooks.ListDeliveries(r.Context(), userID, webhookID, queryLimit(r, 20, 100))
	if err != nil {
		if errors.Is(err, service.ErrWebhookNotFound) {
			writeError(w, http.StatusNotFound, "webhook not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to list deliveries")
		return
	}

	writeJSON(w, http.StatusOK, deliveries)
}
