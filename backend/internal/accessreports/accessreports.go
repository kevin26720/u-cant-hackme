// Package accessreports holds the login-problem reports: a person who cannot get into their account (an
// account with their e-mail already exists and they did not create it, they lost their recovery code...) files
// one WITHOUT a session, and administrators read and attend them from a private module.
//
// The package knows nothing about roles: the admin routes are mounted by the caller behind whatever guard
// the platform uses for administrators (today the /api/admin group: authentication + the admin role).
package accessreports

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
)

// Kinds of report (what the person is telling us).
const (
	KindLinkedAccount = "linked_account_email" // "an account with my e-mail exists and I did not create it"
	KindLostCode      = "lost_recovery_code"   // "I lost my recovery code"
	// KindContact is a general message from the "Contáctanos" form (landing and documentation): the person is
	// not reporting a login problem, they write to support. It travels through the same table and admin module.
	KindContact = "contact"
)

// Statuses of attention.
const (
	StatusPending   = "pending"
	StatusReviewing = "reviewing"
	StatusResolved  = "resolved"
	StatusDismissed = "dismissed"
)

var validKinds = map[string]bool{KindLinkedAccount: true, KindLostCode: true, KindContact: true}
var validStatuses = map[string]bool{StatusPending: true, StatusReviewing: true, StatusResolved: true, StatusDismissed: true}

// phonePattern: digits, spaces and the usual separators, 7-20 characters.
var phonePattern = regexp.MustCompile(`^\+?[0-9][0-9 ()\-]{5,18}[0-9]$`)

// Report is one row, as the administrators see it.
type Report struct {
	ID            string     `db:"id" json:"id"`
	Kind          string     `db:"kind" json:"kind"`
	AffectedEmail string     `db:"affected_email" json:"affected_email"`
	Provider      *string    `db:"provider" json:"provider"`
	Description   string     `db:"description" json:"description"`
	ContactEmail  *string    `db:"contact_email" json:"contact_email"`
	ContactPhone  *string    `db:"contact_phone" json:"contact_phone"`
	Status        string     `db:"status" json:"status"`
	AdminNote     *string    `db:"admin_note" json:"admin_note"`
	ReviewedBy    *string    `db:"reviewed_by" json:"reviewed_by"`
	ReviewedAt    *time.Time `db:"reviewed_at" json:"reviewed_at"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
}

// Service stores and reads the reports.
type Service struct{ db *sqlx.DB }

func NewService(conn *sqlx.DB) *Service { return &Service{db: conn} }

// CreateRequest is the body of POST /auth/access-reports.
type CreateRequest struct {
	// linked_account_email | lost_recovery_code | contact
	Kind string `json:"kind" validate:"required,max=32"`
	// The e-mail of the account the person cannot enter. For kind "contact" it may be left out: the contact
	// e-mail is used instead.
	AffectedEmail string `json:"affected_email" validate:"omitempty,email,max=254"`
	// google | github, when the problem came from a quick-access sign-in.
	Provider    string `json:"provider" validate:"omitempty,oneof=google github"`
	Description string `json:"description" validate:"required,min=10,max=1000"`
	// At least one of the two contacts is required.
	ContactEmail string `json:"contact_email" validate:"omitempty,email,max=254"`
	ContactPhone string `json:"contact_phone" validate:"omitempty,max=32"`
}

// Normalize checks and cleans a request; Create stores a normalized one.
func Normalize(in CreateRequest) (CreateRequest, error) {
	if !validKinds[in.Kind] {
		return in, httpx.BadRequest("Tipo de reporte no válido")
	}
	in.AffectedEmail = strings.ToLower(strings.TrimSpace(in.AffectedEmail))
	in.Description = strings.TrimSpace(in.Description)
	in.ContactEmail = strings.ToLower(strings.TrimSpace(in.ContactEmail))
	in.ContactPhone = strings.TrimSpace(in.ContactPhone)
	if len(in.Description) < 10 {
		return in, httpx.BadRequest("Cuéntanos un poco más (mínimo 10 caracteres)")
	}
	if in.Kind == KindContact {
		// A contact message needs a way to answer: the e-mail is required, the phone is optional.
		if in.ContactEmail == "" {
			return in, httpx.BadRequest("Escribe un correo de contacto para que soporte pueda responderte")
		}
		in.AffectedEmail = in.ContactEmail
		in.Provider = ""
	} else if in.AffectedEmail == "" {
		return in, httpx.BadRequest("Escribe el correo de la cuenta afectada")
	}
	if in.Kind != KindContact && in.ContactEmail == "" && in.ContactPhone == "" {
		return in, httpx.BadRequest("Deja un correo o un teléfono de contacto para que soporte pueda responderte")
	}
	if in.ContactPhone != "" && !phonePattern.MatchString(in.ContactPhone) {
		return in, httpx.BadRequest("El teléfono no es válido")
	}
	return in, nil
}

func (s *Service) Create(ctx context.Context, in CreateRequest) (*Report, error) {
	var r Report
	err := s.db.GetContext(ctx, &r,
		`INSERT INTO access_reports (kind, affected_email, provider, description, contact_email, contact_phone)
		 VALUES ($1, $2, NULLIF($3, ''), $4, NULLIF($5, ''), NULLIF($6, '')) RETURNING *`,
		in.Kind, in.AffectedEmail, in.Provider, in.Description, in.ContactEmail, in.ContactPhone)
	return &r, err
}

// List returns the reports, newest first; `status` ("" = all) narrows them.
func (s *Service) List(ctx context.Context, status string) ([]Report, error) {
	out := []Report{}
	err := s.db.SelectContext(ctx, &out,
		`SELECT * FROM access_reports WHERE ($1 = '' OR status = $1) ORDER BY created_at DESC LIMIT 500`, status)
	return out, err
}

// PendingCount is how many reports still wait for an administrator.
func (s *Service) PendingCount(ctx context.Context) (int, error) {
	var n int
	err := s.db.GetContext(ctx, &n, `SELECT count(*) FROM access_reports WHERE status = 'pending'`)
	return n, err
}

// UpdateRequest is the body of PATCH /admin/access-reports/{id}.
type UpdateRequest struct {
	Status string `json:"status" validate:"required,oneof=pending reviewing resolved dismissed"`
	Note   string `json:"note" validate:"max=1000"`
}

// Update moves a report to a status and records who attended it.
func (s *Service) Update(ctx context.Context, id, adminID string, in UpdateRequest) (*Report, error) {
	if !validStatuses[in.Status] {
		return nil, httpx.BadRequest("Estado no válido")
	}
	var r Report
	err := s.db.GetContext(ctx, &r,
		`UPDATE access_reports SET status = $2, admin_note = NULLIF($3, ''), reviewed_by = $4, reviewed_at = now()
		 WHERE id::text = $1 RETURNING *`, id, in.Status, strings.TrimSpace(in.Note), adminID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Reporte no encontrado")
	}
	return &r, err
}

// ----- HTTP -----

type Handler struct {
	svc       *Service
	ipLimit   *limiter
	mailLimit *limiter
}

// NewHandler builds the handler. It caps how many reports one address (30 per hour) and one affected e-mail
// (3 per day) can file, so the public form cannot be used to flood the administrators.
func NewHandler(s *Service) *Handler {
	return &Handler{svc: s, ipLimit: newLimiter(time.Hour, 30), mailLimit: newLimiter(24*time.Hour, 3)}
}

// limiter is a sliding-window counter per key.
type limiter struct {
	mu     sync.Mutex
	window time.Duration
	max    int
	hits   map[string][]time.Time
}

func newLimiter(window time.Duration, max int) *limiter {
	return &limiter{window: window, max: max, hits: map[string][]time.Time{}}
}

func (l *limiter) allow(key string) bool {
	key = strings.ToLower(strings.TrimSpace(key))
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	kept := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if now.Sub(t) < l.window {
			kept = append(kept, t)
		}
	}
	if len(kept) >= l.max {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	if len(l.hits) > 10000 {
		for k, ts := range l.hits {
			if len(ts) == 0 || now.Sub(ts[len(ts)-1]) >= l.window {
				delete(l.hits, k)
			}
		}
	}
	return true
}

// PublicRoutes mounts the report form's endpoint (no session): POST /access-reports.
func (h *Handler) PublicRoutes(r chi.Router) {
	r.Post("/access-reports", httpx.H(h.create))
}

// AdminRoutes mounts the administrators' endpoints. The caller wraps them in the admin guard.
func (h *Handler) AdminRoutes(r chi.Router) {
	r.Get("/", httpx.H(h.list))
	r.Patch("/{id}", httpx.H(h.update))
}

// CreatedResponse confirms a report without echoing anything back.
type CreatedResponse struct {
	ID      string `json:"id"`
	Message string `json:"message"`
}

// create godoc
//
//	@Summary		Enviar un reporte de problema de acceso (sin sesión)
//	@Description	Lo usa quien no puede entrar a su cuenta (ya existe una con su correo, perdió su código de recuperación). Requiere un correo o teléfono de contacto. Solo lo leen los administradores.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		CreateRequest	true	"Reporte"
//	@Success		201		{object}	CreatedResponse
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/access-reports [post]
func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	var in CreateRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in, err := Normalize(in)
	if err != nil {
		return err
	}
	// Only well-formed reports count against the limits.
	if !h.ipLimit.allow(r.RemoteAddr) || !h.mailLimit.allow(in.AffectedEmail) {
		return httpx.TooManyRequests("Ya enviaste varios reportes. Espera un tiempo antes de enviar otro.")
	}
	rep, err := h.svc.Create(r.Context(), in)
	if err != nil {
		return err
	}
	return httpx.Created(w, CreatedResponse{ID: rep.ID, Message: "Recibimos tu reporte. Soporte te responderá por el contacto que dejaste."})
}

// ListResponse is the admin list with the pending counter.
type ListResponse struct {
	Pending int      `json:"pending"`
	Items   []Report `json:"items"`
}

// list godoc
//
//	@Summary	Listar los reportes de problemas de acceso (solo administradores)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		status	query		string	false	"Filtrar por estado"	Enums(pending, reviewing, resolved, dismissed)
//	@Success	200		{object}	ListResponse
//	@Router		/admin/access-reports [get]
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	status := r.URL.Query().Get("status")
	if status != "" && !validStatuses[status] {
		return httpx.BadRequest("Estado no válido")
	}
	items, err := h.svc.List(r.Context(), status)
	if err != nil {
		return err
	}
	n, err := h.svc.PendingCount(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, ListResponse{Pending: n, Items: items})
}

// update godoc
//
//	@Summary	Marcar un reporte de acceso (en revisión, resuelto, descartado)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string			true	"ID del reporte"
//	@Param		body	body		UpdateRequest	true	"Estado y nota"
//	@Success	200		{object}	Report
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/admin/access-reports/{id} [patch]
func (h *Handler) update(w http.ResponseWriter, r *http.Request) error {
	actor, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in UpdateRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	rep, err := h.svc.Update(r.Context(), chi.URLParam(r, "id"), actor.ID, in)
	if err != nil {
		return err
	}
	return httpx.OK(w, rep)
}
