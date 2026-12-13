package handler

import (
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"io"
	"net/http"
	"strings"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/go-chi/chi/v5"
	qrcode "github.com/skip2/go-qrcode"

	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/service"
)

type LabelHandler struct {
	labels   *service.LabelService
	webhooks *service.WebhookService
	baseURL  string
}

func NewLabelHandler(labels *service.LabelService, webhooks *service.WebhookService, baseURL string) *LabelHandler {
	return &LabelHandler{labels: labels, webhooks: webhooks, baseURL: baseURL}
}

func (h *LabelHandler) labelResponse(label *model.Label) model.LabelResponse {
	return model.LabelResponse{
		Label:     *label,
		QRCodeURL: fmt.Sprintf("%s/api/v1/labels/%s/image", h.baseURL, label.ReferenceCode),
	}
}

// writeLabelError maps the label/share/grant sentinel errors shared by the
// label endpoints. It returns false when err is not one of them.
func writeLabelError(w http.ResponseWriter, err error) bool {
	switch {
	case errors.Is(err, service.ErrLabelNotFound):
		writeError(w, http.StatusNotFound, "label not found")
	case errors.Is(err, service.ErrShareNotFound):
		writeError(w, http.StatusNotFound, "share not found")
	case errors.Is(err, service.ErrCourierRequired):
		writeError(w, http.StatusBadRequest, "courier_id is required (max 128 characters)")
	case errors.Is(err, service.ErrInvalidWindow):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, service.ErrNotLabelBusiness):
		writeError(w, http.StatusForbidden, "label belongs to a different business")
	case errors.Is(err, service.ErrNotDelegated):
		writeError(w, http.StatusForbidden, "business is not delegated for this share")
	case errors.Is(err, service.ErrScanNotGranted):
		writeError(w, http.StatusForbidden, "scanning is not granted to this business")
	case errors.Is(err, service.ErrScopeExceeded):
		writeError(w, http.StatusForbidden, "delegated scope does not allow creating a label")
	case errors.Is(err, service.ErrWindowNotOpen):
		writeError(w, http.StatusForbidden, "delivery window has not opened yet")
	case errors.Is(err, service.ErrWindowClosed):
		writeError(w, http.StatusForbidden, "delivery window has closed")
	case errors.Is(err, service.ErrWindowNotSet):
		writeError(w, http.StatusConflict, "delivery window is not set")
	case errors.Is(err, service.ErrLabelDelivered):
		writeError(w, http.StatusGone, "label has already been delivered")
	case errors.Is(err, service.ErrShareRevoked):
		writeError(w, http.StatusGone, "share has been revoked")
	case errors.Is(err, service.ErrShareExpired):
		writeError(w, http.StatusGone, "share has expired")
	case errors.Is(err, service.ErrMaxAccesses):
		writeError(w, http.StatusGone, "maximum accesses reached")
	case errors.Is(err, service.ErrDelegationExpired):
		writeError(w, http.StatusGone, "delegation has expired")
	case errors.Is(err, service.ErrDelegationMaxHits):
		writeError(w, http.StatusGone, "delegation maximum accesses reached")
	case errors.Is(err, service.ErrResolutionLimit):
		writeError(w, http.StatusPaymentRequired, "resolution limit reached — upgrade your plan at addrpass.com/pricing")
	default:
		return false
	}
	return true
}

// Create generates a shipping label for a share. Callers: the share owner
// (user token, by share_id) or a business holding a grant on the share
// (business token, by share_id or share_token) — typically the carrier, which
// also sets the delivery window.
func (h *LabelHandler) Create(w http.ResponseWriter, r *http.Request) {
	var req model.CreateLabelRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.ShareID == "" && req.ShareToken == "" {
		writeError(w, http.StatusBadRequest, "share_id or share_token is required")
		return
	}

	label, err := h.labels.Create(r.Context(), service.CreateLabelInput{
		UserID:   middleware.GetUserID(r.Context()),
		Business: middleware.GetBusiness(r.Context()),
		Request:  req,
	})
	if err != nil {
		if !writeLabelError(w, err) {
			observability.Error(r.Context(), "create label", err)
			writeError(w, http.StatusInternalServerError, "failed to create label")
		}
		return
	}

	writeJSON(w, http.StatusCreated, h.labelResponse(label))
}

// SetWindow sets or moves the delivery window of a label (carrier only).
func (h *LabelHandler) SetWindow(w http.ResponseWriter, r *http.Request) {
	var req model.UpdateLabelRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	label, err := h.labels.SetWindow(r.Context(), middleware.GetBusiness(r.Context()), chi.URLParam(r, "reference"), req)
	if err != nil {
		if !writeLabelError(w, err) {
			observability.Error(r.Context(), "set label window", err)
			writeError(w, http.StatusInternalServerError, "failed to update label")
		}
		return
	}

	writeJSON(w, http.StatusOK, h.labelResponse(label))
}

// Scan is called by the carrier's app when a courier scans the code on a
// parcel. It returns the delivery address only inside the delivery window.
func (h *LabelHandler) Scan(w http.ResponseWriter, r *http.Request) {
	var req model.ScanLabelRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	business := middleware.GetBusiness(r.Context())
	ip := middleware.ClientIP(r)

	result, err := h.labels.Scan(r.Context(), service.ScanInput{
		Reference: chi.URLParam(r, "reference"),
		Business:  business,
		CourierID: req.CourierID,
		IP:        ip,
		UserAgent: r.Header.Get("User-Agent"),
	})

	// Allowed or refused, the owner hears about every scan of their label.
	if result != nil {
		event := model.ScanEvent{
			ShareID:        result.ShareID,
			LabelReference: result.Label.ReferenceCode,
			BusinessID:     business.ID,
			BusinessName:   business.Name,
			CourierID:      strings.TrimSpace(req.CourierID),
			Outcome:        model.OutcomeAllowed,
			Scope:          string(result.Scope),
			IP:             ip,
		}
		if err != nil {
			event.Outcome, event.Reason = model.OutcomeRefused, result.Reason
		}
		h.webhooks.Dispatch(result.OwnerID, model.WebhookEventScan, event)
	}

	if err != nil {
		if !writeLabelError(w, err) {
			observability.Error(r.Context(), "scan label", err)
			writeError(w, http.StatusInternalServerError, "failed to scan label")
		}
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, model.ScanLabelResponse{
		Address:     result.Address,
		Scope:       string(result.Scope),
		Reference:   result.Label.ReferenceCode,
		WindowStart: result.WindowStart,
		WindowEnd:   result.WindowEnd,
	})
}

// Delivered marks the label delivered and expires the underlying share.
func (h *LabelHandler) Delivered(w http.ResponseWriter, r *http.Request) {
	// The body is optional.
	var req model.DeliveredLabelRequest
	if err := readJSON(r, &req); err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	business := middleware.GetBusiness(r.Context())

	result, err := h.labels.Delivered(r.Context(), service.DeliveredInput{
		Reference: chi.URLParam(r, "reference"),
		Business:  business,
		CourierID: req.CourierID,
		IP:        middleware.ClientIP(r),
		UserAgent: r.Header.Get("User-Agent"),
	})
	if err != nil {
		if !writeLabelError(w, err) {
			observability.Error(r.Context(), "mark label delivered", err)
			writeError(w, http.StatusInternalServerError, "failed to mark label delivered")
		}
		return
	}

	if !result.AlreadyDelivered {
		h.webhooks.Dispatch(result.OwnerID, model.WebhookEventDelivered, model.DeliveredEvent{
			ShareID:        result.ShareID,
			LabelReference: result.Label.ReferenceCode,
			BusinessID:     business.ID,
			BusinessName:   business.Name,
			CourierID:      strings.TrimSpace(req.CourierID),
			DeliveredAt:    *result.Label.DeliveredAt,
		})
	}

	writeJSON(w, http.StatusOK, h.labelResponse(&result.Label))
}

// GetLabelImage generates a shipping label PNG with QR code + reference + zone
func (h *LabelHandler) GetLabelImage(w http.ResponseWriter, r *http.Request) {
	refCode := chi.URLParam(r, "reference")

	label, err := h.labels.GetByReference(r.Context(), refCode)
	if err != nil {
		if errors.Is(err, service.ErrLabelNotFound) {
			writeError(w, http.StatusNotFound, "label not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to get label")
		return
	}

	// The QR code carries only the reference code. It deliberately does not
	// contain the share token: anyone can photograph a parcel, and the code
	// is useless without the carrier's credentials and an open delivery window.
	qrImg, err := qrcode.New(label.ReferenceCode, qrcode.Medium)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate QR")
		return
	}
	qrImg.DisableBorder = false
	qrPNG := qrImg.Image(256)

	// Create label: 600x300 white canvas
	labelWidth, labelHeight := 600, 300
	img := image.NewRGBA(image.Rect(0, 0, labelWidth, labelHeight))
	draw.Draw(img, img.Bounds(), &image.Uniform{color.White}, image.Point{}, draw.Src)

	// Draw QR code on the left (20px padding)
	qrBounds := qrPNG.Bounds()
	qrOffset := image.Pt(20, (labelHeight-qrBounds.Dy())/2)
	draw.Draw(img, qrBounds.Add(qrOffset), qrPNG, qrBounds.Min, draw.Over)

	// Draw border
	borderColor := color.RGBA{200, 200, 200, 255}
	for x := 0; x < labelWidth; x++ {
		img.Set(x, 0, borderColor)
		img.Set(x, labelHeight-1, borderColor)
	}
	for y := 0; y < labelHeight; y++ {
		img.Set(0, y, borderColor)
		img.Set(labelWidth-1, y, borderColor)
	}

	// Note: For production, use a font rendering library (e.g., golang.org/x/image/font)
	// For MVP, the QR code carries the reference code. The reference and zone codes
	// are returned in the JSON response and can be printed by the caller's label system.

	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("X-Label-Reference", label.ReferenceCode)
	w.Header().Set("X-Label-Zone", label.ZoneCode)
	png.Encode(w, img)
}

// ListForBusiness — labels created by one of the caller's businesses.
// GET /api/v1/businesses/{businessId}/labels?limit=N
func (h *LabelHandler) ListForBusiness(w http.ResponseWriter, r *http.Request) {
	userID := middleware.GetUserID(r.Context())
	businessID := chi.URLParam(r, "businessId")

	labels, err := h.labels.ListForBusiness(r.Context(), userID, businessID, queryLimit(r, 50, 200))
	if err != nil {
		if errors.Is(err, service.ErrBusinessNotFound) {
			writeError(w, http.StatusNotFound, "business not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to list labels")
		return
	}

	writeJSON(w, http.StatusOK, labels)
}
