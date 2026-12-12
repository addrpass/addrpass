package handler

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/service"
)

type DelegationHandler struct {
	delegations *service.DelegationService
}

func NewDelegationHandler(delegations *service.DelegationService) *DelegationHandler {
	return &DelegationHandler{delegations: delegations}
}

// Create — delegates a share to a business. The caller is either the share
// owner (user token) or a business that already holds a grant on the share
// and passes on part of it (business token), e.g. retailer -> carrier.
func (h *DelegationHandler) Create(w http.ResponseWriter, r *http.Request) {
	var req model.CreateDelegationRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if (req.ShareID == "" && req.ShareToken == "") || req.ToBusinessID == "" {
		writeError(w, http.StatusBadRequest, "share_id (or share_token) and to_business_id are required")
		return
	}

	var d *model.Delegation
	var err error
	if biz := middleware.GetBusiness(r.Context()); biz != nil {
		d, err = h.delegations.CreateByBusiness(r.Context(), biz, req)
	} else {
		d, err = h.delegations.CreateByUser(r.Context(), middleware.GetUserID(r.Context()), req)
	}
	if err != nil {
		switch {
		case errors.Is(err, service.ErrShareNotFound):
			writeError(w, http.StatusNotFound, "share not found")
		case errors.Is(err, service.ErrBusinessNotFound):
			writeError(w, http.StatusNotFound, "business not found")
		case errors.Is(err, service.ErrShareRevoked), errors.Is(err, service.ErrShareExpired):
			writeError(w, http.StatusGone, "share is no longer active")
		case errors.Is(err, service.ErrNotDelegated), errors.Is(err, service.ErrDelegationExpired), errors.Is(err, service.ErrDelegationMaxHits):
			writeError(w, http.StatusForbidden, "business is not delegated for this share")
		case errors.Is(err, service.ErrCannotDelegateUp):
			writeError(w, http.StatusBadRequest, "cannot delegate higher scope than the share")
		case errors.Is(err, service.ErrInvalidScope):
			writeError(w, http.StatusBadRequest, "invalid scope")
		case errors.Is(err, service.ErrScanNeedsAuthenticatedShare):
			writeError(w, http.StatusBadRequest, "scan_scope requires a share with access_type \"authenticated\"")
		default:
			writeError(w, http.StatusInternalServerError, "failed to create delegation")
		}
		return
	}

	writeJSON(w, http.StatusCreated, d)
}

// ListForShare — share owner views all delegations
func (h *DelegationHandler) ListForShare(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	shareID := chi.URLParam(r, "shareId")

	delegations, err := h.delegations.ListForShare(r.Context(), userID, shareID)
	if err != nil {
		if errors.Is(err, service.ErrShareNotFound) {
			writeError(w, http.StatusNotFound, "share not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to list delegations")
		return
	}

	writeJSON(w, http.StatusOK, delegations)
}

// ListGrants — the delegations one of the caller's businesses has received
// GET /api/v1/businesses/{businessId}/grants
func (h *DelegationHandler) ListGrants(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	businessID := chi.URLParam(r, "businessId")

	delegations, err := h.delegations.ListForBusiness(r.Context(), userID, businessID)
	if err != nil {
		if errors.Is(err, service.ErrBusinessNotFound) {
			writeError(w, http.StatusNotFound, "business not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to list grants")
		return
	}

	writeJSON(w, http.StatusOK, delegations)
}

// Revoke — share owner revokes a delegation
func (h *DelegationHandler) Revoke(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	delegationID := chi.URLParam(r, "id")

	err := h.delegations.Revoke(r.Context(), userID, delegationID)
	if err != nil {
		if errors.Is(err, service.ErrDelegationNotFound) {
			writeError(w, http.StatusNotFound, "delegation not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to revoke delegation")
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}
