// Package events manages the public events calendar.
package events

import (
	"database/sql"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

type CreateRequest struct {
	Title       string  `json:"title" validate:"required" example:"CTF nocturno — forense en vivo"`
	Description *string `json:"description"`
	Category    *string `json:"category" example:"forense"`
	StartsAt    string  `json:"starts_at" validate:"required" example:"2026-09-10T20:00:00.000Z"`
	EndsAt      *string `json:"ends_at"`
	IsActive    *bool   `json:"is_active"`
}

type UpdateRequest struct {
	Title       *string `json:"title"`
	Description *string `json:"description"`
	Category    *string `json:"category"`
	StartsAt    *string `json:"starts_at"`
	EndsAt      *string `json:"ends_at"`
	IsActive    *bool   `json:"is_active"`
}

type Handler struct {
	db    *sqlx.DB
	auth  func(http.Handler) http.Handler
	admin func(http.Handler) http.Handler
}

func NewHandler(d *sqlx.DB, auth, admin func(http.Handler) http.Handler) *Handler {
	return &Handler{db: d, auth: auth, admin: admin}
}

func (h *Handler) Routes(r chi.Router) {
	r.Get("/", httpx.H(h.list))
	r.With(h.auth, h.admin).Post("/", httpx.H(h.create))
	r.With(h.auth, h.admin).Patch("/{id}", httpx.H(h.update))
	r.With(h.auth, h.admin).Delete("/{id}", httpx.H(h.remove))
}

func parseTime(field, v string) (time.Time, error) {
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02"} {
		if t, err := time.Parse(layout, v); err == nil {
			return t, nil
		}
	}
	return time.Time{}, &httpx.Error{Status: 400, Message: []string{field + " must be a valid ISO 8601 date string"}}
}

// list godoc
//
//	@Summary	Listar eventos activos (público)
//	@Tags		Events
//	@Produce	json
//	@Success	200	{array}	models.Event
//	@Router		/events [get]
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	rows := []models.Event{}
	if err := h.db.SelectContext(r.Context(), &rows,
		`SELECT * FROM events WHERE is_active = true ORDER BY starts_at ASC`); err != nil {
		return err
	}
	return httpx.OK(w, rows)
}

// create godoc
//
//	@Summary	Crear un evento (admin)
//	@Tags		Events
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		CreateRequest	true	"Evento"
//	@Success	201		{object}	models.Event
//	@Router		/events [post]
func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	var req CreateRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	starts, err := parseTime("starts_at", req.StartsAt)
	if err != nil {
		return err
	}
	var ends *time.Time
	if req.EndsAt != nil && *req.EndsAt != "" {
		t, err := parseTime("ends_at", *req.EndsAt)
		if err != nil {
			return err
		}
		ends = &t
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	var e models.Event
	err = h.db.GetContext(r.Context(), &e, `INSERT INTO events (title, description, category, starts_at, ends_at, is_active)
		VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, req.Title, req.Description, req.Category, starts, ends, active)
	if err != nil {
		return err
	}
	return httpx.Created(w, e)
}

// update godoc
//
//	@Summary	Actualizar un evento (admin)
//	@Tags		Events
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string			true	"ID del evento"
//	@Param		body	body		UpdateRequest	true	"Campos a actualizar"
//	@Success	200		{object}	models.Event
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/events/{id} [patch]
func (h *Handler) update(w http.ResponseWriter, r *http.Request) error {
	var req UpdateRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	var e models.Event
	err := h.db.GetContext(r.Context(), &e, `SELECT * FROM events WHERE id::text = $1`, chi.URLParam(r, "id"))
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.NotFound("Event not found")
	}
	if err != nil {
		return err
	}
	if req.Title != nil {
		e.Title = *req.Title
	}
	if req.Description != nil {
		e.Description = req.Description
	}
	if req.Category != nil {
		e.Category = req.Category
	}
	if req.StartsAt != nil && *req.StartsAt != "" {
		t, err := parseTime("starts_at", *req.StartsAt)
		if err != nil {
			return err
		}
		e.StartsAt = t
	}
	if req.EndsAt != nil && *req.EndsAt != "" {
		t, err := parseTime("ends_at", *req.EndsAt)
		if err != nil {
			return err
		}
		e.EndsAt = &t
	}
	if req.IsActive != nil {
		e.IsActive = *req.IsActive
	}
	err = h.db.GetContext(r.Context(), &e, `UPDATE events SET title=$2, description=$3, category=$4, starts_at=$5,
		ends_at=$6, is_active=$7 WHERE id = $1 RETURNING *`, e.ID, e.Title, e.Description, e.Category, e.StartsAt, e.EndsAt, e.IsActive)
	if err != nil {
		return err
	}
	return httpx.OK(w, e)
}

// remove godoc
//
//	@Summary	Eliminar un evento (admin)
//	@Tags		Events
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del evento"
//	@Success	200	{object}	map[string]string
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/events/{id} [delete]
func (h *Handler) remove(w http.ResponseWriter, r *http.Request) error {
	res, err := h.db.ExecContext(r.Context(), `DELETE FROM events WHERE id::text = $1`, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.NotFound("Event not found")
	}
	return httpx.OK(w, map[string]string{"message": "Event deleted"})
}
