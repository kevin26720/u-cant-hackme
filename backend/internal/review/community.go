package review

import (
	"context"
	"fmt"
	"net/http"
	"regexp"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/labs"
	"ctf-platform/backend/internal/models"
)

// Community uploads (Phase 8D): any user who meets the requirement may submit a challenge to the same
// review pipeline the admins use (AI review + base-image allowlist, both blocking). An approved
// challenge is published at once, with the uploader as its author.

const (
	// maxUploadBody caps the whole request of a community upload (files are limited to 20 MB).
	maxUploadBody = 25 << 20
	// staleReview: a review not updated for this long no longer counts as "in progress" (a backend
	// restart in the middle of a review leaves its row queued/running forever).
	staleReview = "10 minutes"

	// Caps for non-admin uploads.
	communityMaxCPU     = 0.5
	communityMaxMemory  = 256 << 20
	communityMaxMinutes = 120
)

// Eligibility is the answer of GET /labs/community/eligibility.
type Eligibility struct {
	Allowed       bool   `json:"allowed"`
	Reason        string `json:"reason,omitempty"`
	Admin         bool   `json:"admin"`
	Points        int    `db:"points" json:"points"`
	Solved        int    `db:"solved" json:"solved"`
	MinPoints     int    `json:"min_points"`
	MinSolved     int    `json:"min_solved"`
	InProgress    int    `db:"in_progress" json:"in_progress"`
	MaxInProgress int    `json:"max_in_progress"`
	Today         int    `db:"today" json:"today"`
	MaxPerDay     int    `json:"max_per_day"`
	MaxPoints     int    `json:"max_points"`
}

// Eligibility tells whether userID may upload a challenge now, and why not.
func (s *Service) Eligibility(ctx context.Context, userID, role string) (*Eligibility, error) {
	return s.eligibility(ctx, s.db, userID, role)
}

func (s *Service) eligibility(ctx context.Context, q sqlx.QueryerContext, userID, role string) (*Eligibility, error) {
	e := &Eligibility{Admin: role == models.RoleAdmin, MinPoints: s.cfg.CommunityMinPoints, MinSolved: s.cfg.CommunityMinSolved,
		MaxInProgress: s.cfg.CommunityMaxInProgress, MaxPerDay: s.cfg.CommunityMaxPerDay, MaxPoints: s.cfg.CommunityMaxPoints}
	// Same sums as the ranking (ranking.go).
	if err := sqlx.GetContext(ctx, q, e, `SELECT COALESCE(SUM(COALESCE(uf.points_awarded, f.points)),0)::int AS points, COUNT(uf.id)::int AS solved
		FROM user_flags uf JOIN flags f ON f.id = uf.flag_id WHERE uf.user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	// Every submission counts towards the daily limit, rejected and failed ones too: each one costs an
	// AI review. reviewed_at is the insert time (UTC: the connection runs in UTC).
	if err := sqlx.GetContext(ctx, q, e, `SELECT
		COUNT(*) FILTER (WHERE status IN ('queued','running') AND updated_at > now() - interval '`+staleReview+`')::int AS in_progress,
		COUNT(*) FILTER (WHERE reviewed_at >= date_trunc('day', now()))::int AS today
		FROM template_reviews WHERE submitted_by::text = $1`, userID); err != nil {
		return nil, err
	}
	switch {
	case e.Admin:
		e.Allowed = true
	case e.Points < e.MinPoints && e.Solved < e.MinSolved:
		e.Reason = fmt.Sprintf("Para subir retos necesitas %d puntos o %d retos resueltos (tienes %d puntos y %d resueltos).",
			e.MinPoints, e.MinSolved, e.Points, e.Solved)
	case e.InProgress >= e.MaxInProgress:
		e.Reason = fmt.Sprintf("Ya tienes %d reto(s) en revisión; espera a que termine.", e.InProgress)
	case e.Today >= e.MaxPerDay:
		e.Reason = fmt.Sprintf("Has alcanzado el máximo de %d subidas por día.", e.MaxPerDay)
	default:
		e.Allowed = true
	}
	return e, nil
}

var memoryLimitRe = regexp.MustCompile(`^[0-9]+[kKmMgG]?$`)

// capCommunity fills the defaults of a non-admin upload and rejects what exceeds its caps (CPU,
// memory, time, points). The security profile is always "standard" and the lab is never shared:
// CreateTemplate leaves both at their defaults for uploads.
func (s *Service) capCommunity(req *Request) error {
	var msgs []string
	if req.CPULimit == 0 {
		req.CPULimit = communityMaxCPU
	} else if req.CPULimit > communityMaxCPU {
		msgs = append(msgs, fmt.Sprintf("cpu_limit no puede superar %.1f", communityMaxCPU))
	}
	if req.MemoryLimit == "" {
		req.MemoryLimit = "256m"
	} else if !memoryLimitRe.MatchString(req.MemoryLimit) {
		msgs = append(msgs, "memory_limit debe ser un número con unidad k, m o g (p. ej. 128m)")
	} else if docker.ParseMemory(req.MemoryLimit) > communityMaxMemory {
		msgs = append(msgs, "memory_limit no puede superar 256m")
	}
	if req.MaxTimeMinutes > communityMaxMinutes {
		msgs = append(msgs, fmt.Sprintf("max_time_minutes no puede superar %d", communityMaxMinutes))
	}
	if req.Points > s.cfg.CommunityMaxPoints {
		msgs = append(msgs, fmt.Sprintf("points no puede superar %d", s.cfg.CommunityMaxPoints))
	}
	if len(msgs) > 0 {
		return &httpx.Error{Status: http.StatusBadRequest, Message: msgs}
	}
	return nil
}

// SubmitCommunity queues a review for user u, enforcing the requirement and the limits atomically.
func (s *Service) SubmitCommunity(ctx context.Context, u httpx.User, req Request, files []File) (*SubmitResponse, error) {
	req.SubmittedBy = &u.ID
	if u.Role != models.RoleAdmin {
		req.RequireGuides = true // Phase 8G: hints and a writeup are mandatory for community challenges
		if err := s.capCommunity(&req); err != nil {
			return nil, err
		}
	}
	return s.submit(ctx, req, files, func(ctx context.Context, tx *sqlx.Tx) error {
		e, err := s.eligibility(ctx, tx, u.ID, u.Role)
		if err != nil {
			return err
		}
		if !e.Allowed {
			return httpx.Forbidden(e.Reason)
		}
		return nil
	})
}

// JobFor returns a review job only to whoever submitted it or to an admin. Anyone else gets 404, so
// the endpoint does not confirm that a job id exists.
func (s *Service) JobFor(ctx context.Context, u httpx.User, jobID string) (*models.TemplateReview, error) {
	r, err := s.Status(ctx, jobID)
	if err != nil {
		return nil, err
	}
	if u.Role != models.RoleAdmin && (r.SubmittedBy == nil || *r.SubmittedBy != u.ID) {
		return nil, httpx.NotFound("Trabajo de revisión no encontrado")
	}
	return r, nil
}

// ----- HTTP: /labs/community -----

// CommunityHandler serves the community routes; every route needs a signed-in user.
type CommunityHandler struct {
	svc  *Service
	labs *labs.Service
	auth func(http.Handler) http.Handler
}

func NewCommunityHandler(s *Service, l *labs.Service, auth func(http.Handler) http.Handler) *CommunityHandler {
	return &CommunityHandler{svc: s, labs: l, auth: auth}
}

func (h *CommunityHandler) Routes(r chi.Router) {
	r.Use(h.auth)
	r.Get("/", httpx.H(h.list))
	r.Get("/eligibility", httpx.H(h.eligibility))
	r.Post("/metadata", httpx.H(h.metadata))
	r.Post("/review", httpx.H(h.submit))
	r.Get("/review/{jobId}", httpx.H(h.status))
}

// list godoc
//
//	@Summary	Retos de la comunidad (activos), con su autor
//	@Tags		Comunidad
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	labs.CommunityLab
//	@Router		/labs/community [get]
func (h *CommunityHandler) list(w http.ResponseWriter, r *http.Request) error {
	res, err := h.labs.CommunityTemplates(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// eligibility godoc
//
//	@Summary	¿Puede el usuario subir un reto ahora? (requisito y límites)
//	@Tags		Comunidad
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	review.Eligibility
//	@Router		/labs/community/eligibility [get]
func (h *CommunityHandler) eligibility(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	e, err := h.svc.Eligibility(r.Context(), u.ID, u.Role)
	if err != nil {
		return err
	}
	return httpx.OK(w, e)
}

// gate checks the requirement before the body is read, and caps the body size.
func (h *CommunityHandler) gate(w http.ResponseWriter, r *http.Request) (httpx.User, error) {
	u, err := httpx.MustUser(r)
	if err != nil {
		return u, err
	}
	e, err := h.svc.Eligibility(r.Context(), u.ID, u.Role)
	if err != nil {
		return u, err
	}
	if !e.Allowed {
		return u, httpx.Forbidden(e.Reason)
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBody)
	return u, nil
}

// metadata godoc
//
//	@Summary	Inferir metadatos de un reto a partir de sus archivos (IA); requiere poder subir retos
//	@Tags		Comunidad
//	@Security	BearerAuth
//	@Accept		multipart/form-data
//	@Produce	json
//	@Param		files	formData	file	true	"Archivos del reto (o un .zip)"
//	@Success	201		{object}	map[string]interface{}
//	@Failure	403		{object}	httpx.ErrorBody
//	@Router		/labs/community/metadata [post]
func (h *CommunityHandler) metadata(w http.ResponseWriter, r *http.Request) error {
	if _, err := h.gate(w, r); err != nil {
		return err
	}
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return httpx.BadRequest("Se esperaba multipart/form-data (máximo 20 MB de archivos)")
	}
	files, err := CollectFiles(r, "files")
	if err != nil {
		return err
	}
	res, err := h.svc.InferMetadata(r.Context(), files)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// submit godoc
//
//	@Summary		Subir un reto de la comunidad a revisión (IA); responde 202
//	@Description	Mismos campos que POST /admin/templates/review. Requisito: COMMUNITY_UPLOAD_MIN_POINTS puntos o
//	@Description	COMMUNITY_UPLOAD_MIN_SOLVED retos resueltos; como mucho COMMUNITY_UPLOAD_MAX_IN_PROGRESS en revisión y
//	@Description	COMMUNITY_UPLOAD_MAX_PER_DAY al día. Topes: cpu 0.5, memoria 256m, 120 minutos, COMMUNITY_UPLOAD_MAX_POINTS
//	@Description	puntos. Los admins no tienen límites. Si se aprueba, se publica al momento con el usuario como autor.
//	@Tags			Comunidad
//	@Security		BearerAuth
//	@Accept			multipart/form-data
//	@Produce		json
//	@Success		202	{object}	review.SubmitResponse
//	@Failure		400	{object}	httpx.ErrorBody
//	@Failure		403	{object}	httpx.ErrorBody
//	@Router			/labs/community/review [post]
func (h *CommunityHandler) submit(w http.ResponseWriter, r *http.Request) error {
	u, err := h.gate(w, r)
	if err != nil {
		return err
	}
	req, files, err := ParseForm(r)
	if err != nil {
		return err
	}
	res, err := h.svc.SubmitCommunity(r.Context(), u, req, files)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusAccepted, res)
	return nil
}

// status godoc
//
//	@Summary	Estado de una revisión (solo su autor o un admin)
//	@Tags		Comunidad
//	@Security	BearerAuth
//	@Produce	json
//	@Param		jobId	path		string	true	"ID del trabajo"
//	@Success	200		{object}	models.TemplateReview
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/labs/community/review/{jobId} [get]
func (h *CommunityHandler) status(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.JobFor(r.Context(), u, chi.URLParam(r, "jobId"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}
