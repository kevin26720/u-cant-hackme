// Package payments implements the mock checkout that tops up box credits.
package payments

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

type Plan struct {
	ID        string  `json:"id" example:"starter"`
	Credits   int     `json:"credits" example:"200"`
	AmountUSD float64 `json:"amountUsd" example:"4.99"`
}

var plans = []Plan{
	{ID: "starter", Credits: 200, AmountUSD: 4.99},
	{ID: "pro", Credits: 600, AmountUSD: 9.99},
	{ID: "elite", Credits: 1500, AmountUSD: 19.99},
}

type CheckoutRequest struct {
	PlanID string `json:"planId" validate:"required,oneof=starter pro elite" enums:"starter,pro,elite" example:"starter"`
}

type CheckoutResponse struct {
	CheckoutID string `json:"checkoutId"`
	Provider   string `json:"provider"`
	AmountUSD  string `json:"amountUsd"`
	Credits    int    `json:"credits"`
	Status     string `json:"status"`
	MockURL    string `json:"mockUrl"`
	Message    string `json:"message"`
}

type ConfirmResponse struct {
	Message      string `json:"message"`
	PaymentID    string `json:"paymentId"`
	CreditsAdded int    `json:"creditsAdded"`
	NewBalance   *int   `json:"newBalance,omitempty"`
}

type Handler struct {
	db   *sqlx.DB
	auth func(http.Handler) http.Handler
}

func NewHandler(d *sqlx.DB, auth func(http.Handler) http.Handler) *Handler {
	return &Handler{db: d, auth: auth}
}

func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth)
	r.Get("/plans", httpx.H(h.plans))
	r.Post("/checkout", httpx.H(h.checkout))
	r.Post("/checkout/{id}/confirm", httpx.H(h.confirm))
	r.Get("/history", httpx.H(h.history))
}

// plans godoc
//
//	@Summary	Listar planes disponibles (mock)
//	@Tags		Payments
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	Plan
//	@Router		/payments/mock/plans [get]
func (h *Handler) plans(w http.ResponseWriter, r *http.Request) error { return httpx.OK(w, plans) }

// checkout godoc
//
//	@Summary	Crear un checkout simulado
//	@Tags		Payments
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		CheckoutRequest	true	"Plan"
//	@Success	201		{object}	CheckoutResponse
//	@Router		/payments/mock/checkout [post]
func (h *Handler) checkout(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req CheckoutRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	var plan *Plan
	for i := range plans {
		if plans[i].ID == req.PlanID {
			plan = &plans[i]
		}
	}
	if plan == nil {
		return httpx.BadRequest("Plan no valido")
	}
	var p models.MockPayment
	err = h.db.GetContext(r.Context(), &p, `INSERT INTO mock_payments (user_id, plan_id, amount_usd, credits, status, provider)
		VALUES ($1,$2,$3,$4,'pending','mockpay') RETURNING *`, u.ID, plan.ID, fmt.Sprintf("%.2f", plan.AmountUSD), plan.Credits)
	if err != nil {
		return err
	}
	return httpx.Created(w, CheckoutResponse{
		CheckoutID: p.ID, Provider: "mockpay", AmountUSD: p.AmountUSD, Credits: p.Credits, Status: p.Status,
		MockURL: "/api/payments/mock/checkout/" + p.ID,
		Message: "Checkout mock creado. Confirma con POST /api/payments/mock/checkout/:id/confirm",
	})
}

// confirm godoc
//
//	@Summary	Confirmar un checkout simulado
//	@Tags		Payments
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del checkout"
//	@Success	201	{object}	ConfirmResponse
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/payments/mock/checkout/{id}/confirm [post]
func (h *Handler) confirm(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	id := chi.URLParam(r, "id")
	tx, err := h.db.BeginTxx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var p models.MockPayment
	err = tx.GetContext(r.Context(), &p, `SELECT * FROM mock_payments WHERE id::text = $1 AND user_id = $2 FOR UPDATE`, id, u.ID)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.NotFound("Checkout no encontrado")
	}
	if err != nil {
		return err
	}
	if p.Status == "paid" {
		return httpx.Created(w, ConfirmResponse{Message: "Pago ya confirmado", PaymentID: p.ID, CreditsAdded: 0})
	}
	if _, err := tx.ExecContext(r.Context(), `UPDATE mock_payments SET status = 'paid' WHERE id = $1`, p.ID); err != nil {
		return err
	}
	var balance int
	err = tx.GetContext(r.Context(), &balance, `UPDATE users SET box_credits = COALESCE(box_credits,0) + $2 WHERE id = $1 RETURNING box_credits`, u.ID, p.Credits)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.NotFound("Usuario no encontrado")
	}
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return httpx.Created(w, ConfirmResponse{
		Message: "Pago mock confirmado y creditos recargados", PaymentID: p.ID, CreditsAdded: p.Credits, NewBalance: &balance,
	})
}

// history godoc
//
//	@Summary	Historial de pagos del usuario
//	@Tags		Payments
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	models.MockPayment
//	@Router		/payments/mock/history [get]
func (h *Handler) history(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	rows := []models.MockPayment{}
	if err := h.db.SelectContext(r.Context(), &rows,
		`SELECT * FROM mock_payments WHERE user_id = $1 ORDER BY created_at DESC`, u.ID); err != nil {
		return err
	}
	return httpx.OK(w, rows)
}

var _ = context.Background
