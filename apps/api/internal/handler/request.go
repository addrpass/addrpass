package handler

import (
	"encoding/csv"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/go-chi/chi/v5"
	qrcode "github.com/skip2/go-qrcode"

	"github.com/addrpass/addrpass/apps/api/internal/middleware"
	"github.com/addrpass/addrpass/apps/api/internal/model"
	"github.com/addrpass/addrpass/apps/api/internal/service"
)

// RequestHandler serves address requests: the collector's side under
// /api/v1/requests, the answerer's side under /api/v1/request-links/{token}.
type RequestHandler struct {
	requests *service.RequestService
	webhooks *service.WebhookService
	webURL   string
}

func NewRequestHandler(requests *service.RequestService, webhooks *service.WebhookService) *RequestHandler {
	return &RequestHandler{requests: requests, webhooks: webhooks, webURL: "https://addrpass.com"}
}

func (h *RequestHandler) linkURL(token string) string {
	return h.webURL + "/request?t=" + token
}

// fail maps the service's errors to responses. what names the action for the
// fallback message.
func (h *RequestHandler) fail(w http.ResponseWriter, r *http.Request, err error, what string) {
	switch {
	case errors.Is(err, service.ErrRequestNotFound):
		writeError(w, http.StatusNotFound, "request not found")
	case errors.Is(err, service.ErrAnswerNotFound):
		writeError(w, http.StatusNotFound, "answer not found")
	case errors.Is(err, service.ErrAddressNotFound):
		writeError(w, http.StatusNotFound, "address not found")
	case errors.Is(err, service.ErrRequestInvalid):
		writeError(w, http.StatusBadRequest, "a title of at most 120 characters, a valid scope and a closing date in the future are required")
	case errors.Is(err, service.ErrOwnRequest):
		writeError(w, http.StatusConflict, "this is your own request")
	case errors.Is(err, service.ErrRequestClosed):
		writeError(w, http.StatusGone, "this request is closed")
	case errors.Is(err, service.ErrAnswerWithdrawn):
		writeError(w, http.StatusGone, "this answer was withdrawn")
	case errors.Is(err, service.ErrRequestFull):
		writeError(w, http.StatusConflict, "this request cannot take more answers")
	case errors.Is(err, service.ErrRequestLimit):
		writeError(w, http.StatusPaymentRequired, "open request limit reached for your plan")
	case errors.Is(err, service.ErrResolutionLimit):
		writeError(w, http.StatusPaymentRequired, "resolution limit reached — upgrade your plan at addrpass.com/pricing")
	default:
		observability.Error(r.Context(), what, err)
		writeError(w, http.StatusInternalServerError, "failed to "+what)
	}
}

// ─── Collector ──────────────────────────────────────────────

func (h *RequestHandler) Create(w http.ResponseWriter, r *http.Request) {
	var req model.CreateAddressRequestRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	created, err := h.requests.Create(r.Context(), middleware.GetUserID(r.Context()), req)
	if err != nil {
		h.fail(w, r, err, "create request")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]interface{}{"request": created, "url": h.linkURL(created.Token)})
}

func (h *RequestHandler) List(w http.ResponseWriter, r *http.Request) {
	list, err := h.requests.List(r.Context(), middleware.GetUserID(r.Context()))
	if err != nil {
		h.fail(w, r, err, "list requests")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (h *RequestHandler) Get(w http.ResponseWriter, r *http.Request) {
	detail, err := h.requests.Get(r.Context(), middleware.GetUserID(r.Context()), chi.URLParam(r, "id"))
	if err != nil {
		h.fail(w, r, err, "load request")
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (h *RequestHandler) Close(w http.ResponseWriter, r *http.Request) {
	if err := h.requests.Close(r.Context(), middleware.GetUserID(r.Context()), chi.URLParam(r, "id")); err != nil {
		h.fail(w, r, err, "close request")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "closed"})
}

func (h *RequestHandler) Delete(w http.ResponseWriter, r *http.Request) {
	if err := h.requests.Delete(r.Context(), middleware.GetUserID(r.Context()), chi.URLParam(r, "id")); err != nil {
		h.fail(w, r, err, "delete request")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// read runs a logged read and tells each address owner's webhooks about it.
func (h *RequestHandler) read(r *http.Request, shareID string) (*service.ReadResult, error) {
	ip, userAgent := middleware.ClientIP(r), r.Header.Get("User-Agent")
	result, err := h.requests.Read(r.Context(), service.ReadRequest{
		UserID:    middleware.GetUserID(r.Context()),
		RequestID: chi.URLParam(r, "id"),
		ShareID:   shareID,
		IP:        ip,
		UserAgent: userAgent,
	})
	if err != nil {
		return nil, err
	}
	for _, a := range result.Answers {
		h.webhooks.Dispatch(a.OwnerID, model.WebhookEventAccess, model.AccessEvent{
			ShareID: a.ShareID, Token: a.Token, IP: ip, UserAgent: userAgent, Scope: a.Scope,
		})
	}
	return result, nil
}

// ReadAnswer — the collector reads one answer's address.
// GET /api/v1/requests/{id}/answers/{shareId}
func (h *RequestHandler) ReadAnswer(w http.ResponseWriter, r *http.Request) {
	shareID := chi.URLParam(r, "shareId")
	if shareID == "" {
		writeError(w, http.StatusNotFound, "answer not found")
		return
	}
	result, err := h.read(r, shareID)
	if err != nil {
		h.fail(w, r, err, "read answer")
		return
	}
	// Addresses must never be cached by intermediaries.
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, result.Answers[0].AnswerAddress)
}

// csvCell keeps a spreadsheet from running a cell as a formula.
func csvCell(v string) string {
	if v != "" && strings.ContainsRune("=+-@\t\r", rune(v[0])) {
		return "'" + v
	}
	return v
}

// Export — every readable answer of a request as CSV, one logged read each.
// GET /api/v1/requests/{id}/export
func (h *RequestHandler) Export(w http.ResponseWriter, r *http.Request) {
	result, err := h.read(r, "")
	if err != nil {
		h.fail(w, r, err, "export request")
		return
	}

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="addresses.csv"`)
	w.Header().Set("Cache-Control", "no-store")
	out := csv.NewWriter(w)
	out.Write([]string{"Name", "Recipient", "Address line 1", "Address line 2", "Postcode", "City", "State", "Country", "Phone", "Answered"})
	for _, a := range result.Answers {
		row := []string{
			a.Name, a.Address.Recipient, a.Address.Line1, a.Address.Line2, a.Address.PostCode,
			a.Address.City, a.Address.State, a.Address.Country, a.Address.Phone,
		}
		for i := range row {
			row[i] = csvCell(row[i])
		}
		out.Write(append(row, a.AnsweredAt.UTC().Format(time.RFC3339)))
	}
	out.Flush()
}

// ─── Answerer ───────────────────────────────────────────────

// Link — what anyone holding the link sees before answering (public).
// GET /api/v1/request-links/{token}
func (h *RequestHandler) Link(w http.ResponseWriter, r *http.Request) {
	link, err := h.requests.Link(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		h.fail(w, r, err, "load request")
		return
	}
	writeJSON(w, http.StatusOK, link)
}

// QRCode — the request link as a QR code (public, cached).
// GET /api/v1/request-links/{token}/qr
func (h *RequestHandler) QRCode(w http.ResponseWriter, r *http.Request) {
	png, err := qrcode.Encode(h.linkURL(chi.URLParam(r, "token")), qrcode.Medium, 512)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate QR code")
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(png)
}

// Answer — the signed-in caller shares one of their addresses with the collector.
// POST /api/v1/request-links/{token}/answer
func (h *RequestHandler) Answer(w http.ResponseWriter, r *http.Request) {
	var req model.AnswerRequestRequest
	if err := readJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.AddressID == "" {
		writeError(w, http.StatusBadRequest, "address_id is required")
		return
	}
	share, err := h.requests.Answer(r.Context(), middleware.GetUserID(r.Context()), chi.URLParam(r, "token"), req.AddressID)
	if err != nil {
		h.fail(w, r, err, "answer request")
		return
	}
	writeJSON(w, http.StatusOK, share)
}
