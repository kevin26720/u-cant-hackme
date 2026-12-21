package review

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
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
	// Phase 9A: challenges that count towards the per-user quota (see countUploaded) and the quota
	// (0: no limit).
	Uploaded    int `json:"uploaded"`
	MaxUploaded int `json:"max_uploaded"`
}

// countUploaded is the single definition of "uploaded" for the quota, shared by the eligibility gate,
// the transaction of SubmitCommunity and GET /labs/community/mine: the user's community templates that
// are not deleted (published or disabled by an admin) plus the reviews in progress (InProgress, which
// already leaves out stale ones). Rejected, failed and deleted challenges do not count.
func countUploaded(ctx context.Context, q sqlx.QueryerContext, userID string, inProgress int) (int, error) {
	var n int
	err := sqlx.GetContext(ctx, q, &n, `SELECT COUNT(*)::int FROM lab_templates
		WHERE author_id::text = $1 AND generated_by = 'review' AND deleted_at IS NULL`, userID)
	return n + inProgress, err
}

// Eligibility tells whether userID may upload a challenge now, and why not.
func (s *Service) Eligibility(ctx context.Context, userID, role string) (*Eligibility, error) {
	return s.eligibility(ctx, s.db, userID, role)
}

func (s *Service) eligibility(ctx context.Context, q sqlx.QueryerContext, userID, role string) (*Eligibility, error) {
	e := &Eligibility{Admin: models.IsStaff(role), MinPoints: s.cfg.CommunityMinPoints, MinSolved: s.cfg.CommunityMinSolved,
		MaxInProgress: s.cfg.CommunityMaxInProgress, MaxPerDay: s.cfg.CommunityMaxPerDay, MaxPoints: s.cfg.CommunityMaxPoints,
		MaxUploaded: s.cfg.CommunityMaxUploaded}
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
	uploaded, err := countUploaded(ctx, q, userID, e.InProgress)
	if err != nil {
		return nil, err
	}
	e.Uploaded = uploaded
	switch {
	case e.Admin:
		e.Allowed = true
	case e.Points < e.MinPoints && e.Solved < e.MinSolved:
		e.Reason = fmt.Sprintf("Para subir retos necesitas %d puntos o %d retos resueltos (tienes %d puntos y %d resueltos).",
			e.MinPoints, e.MinSolved, e.Points, e.Solved)
	case e.MaxUploaded > 0 && e.Uploaded >= e.MaxUploaded:
		e.Reason = fmt.Sprintf("Tienes %d/%d retos subidos: borra uno de los tuyos para subir otro.", e.Uploaded, e.MaxUploaded)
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
	} else if m := memoryLimitRe.FindString(req.MemoryLimit); strings.TrimLeft(strings.TrimRight(m, "kKmMgG"), "0") == "" {
		msgs = append(msgs, "memory_limit debe ser mayor que 0")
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
	if !models.IsStaff(u.Role) {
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
	if !models.IsStaff(u.Role) && (r.SubmittedBy == nil || *r.SubmittedBy != u.ID) {
		return nil, httpx.NotFound("Trabajo de revisión no encontrado")
	}
	return r, nil
}

// States of a row of GET /labs/community/mine.
const (
	MineInReview  = "en_revision"   // review queued or running (counts)
	MinePublished = "publicado"     // community template not deleted (counts, can be deleted)
	MineDisabled  = "deshabilitado" // an admin decided it cannot be deployed (admin_disabled; counts, can be deleted)
	MineRejected  = "rechazado"     // the review did not approve it (does not count)
	MineFailed    = "fallido"       // the review failed or was interrupted (does not count)
	MineCancelled = "cancelado"     // the author cancelled the review (does not count)
)

// MyChallenge is one row of GET /labs/community/mine. Only metadata: never the flag, the hints, the
// writeup or another user's data.
type MyChallenge struct {
	// ID is the template id for publicado/deshabilitado (the id DELETE takes) and empty otherwise.
	ID string `json:"id,omitempty"`
	// JobID is the review job for en_revision/rechazado/fallido.
	JobID       string     `json:"job_id,omitempty"`
	Name        string     `json:"name"`
	Category    *string    `json:"category"`
	Difficulty  *string    `json:"difficulty"`
	Points      *int       `json:"points"`
	State       string     `json:"state" enums:"en_revision,publicado,deshabilitado,rechazado,fallido,cancelado"`
	Counts      bool       `json:"counts"`
	CanDelete   bool       `json:"can_delete"`
	Progress    int        `json:"progress"`
	Message     *string    `json:"message"`
	PublishedAt *time.Time `json:"published_at"`
	SubmittedAt *time.Time `json:"submitted_at"`
}

// MyChallenges is the answer of GET /labs/community/mine.
type MyChallenges struct {
	Uploaded    int           `json:"uploaded"`
	MaxUploaded int           `json:"max_uploaded"`
	Allowed     bool          `json:"allowed"`
	Reason      string        `json:"reason,omitempty"`
	Challenges  []MyChallenge `json:"challenges"`
}

// Mine lists the user's own community challenges: reviews in progress, published and disabled
// templates, and every rejected/failed review (informative: they do not count), with the quota from
// eligibility.
func (s *Service) Mine(ctx context.Context, u httpx.User) (*MyChallenges, error) {
	e, err := s.eligibility(ctx, s.db, u.ID, u.Role)
	if err != nil {
		return nil, err
	}
	out := &MyChallenges{Uploaded: e.Uploaded, MaxUploaded: e.MaxUploaded, Allowed: e.Allowed, Reason: e.Reason,
		Challenges: []MyChallenge{}}

	var reviews []struct {
		JobID      string    `db:"job_id"`
		Name       string    `db:"name"`
		Category   *string   `db:"category"`
		Difficulty *string   `db:"difficulty"`
		Points     *int      `db:"points"`
		Status     string    `db:"status"`
		Fresh      bool      `db:"fresh"`
		Progress   int       `db:"progress"`
		Message    *string   `db:"message"`
		Submitted  time.Time `db:"reviewed_at"`
	}
	// Reviews that did not publish a template (the published ones are listed as templates below).
	if err := s.db.SelectContext(ctx, &reviews, `SELECT job_id, COALESCE(request->>'name', filename) AS name,
		request->>'category' AS category, request->>'difficulty' AS difficulty, (request->>'points')::int AS points,
		status, (updated_at > now() - interval '`+staleReview+`') AS fresh, progress, message, reviewed_at
		FROM template_reviews WHERE submitted_by::text = $1 AND template_id IS NULL
		ORDER BY reviewed_at DESC`, u.ID); err != nil {
		return nil, err
	}
	for _, r := range reviews {
		c := MyChallenge{JobID: r.JobID, Name: r.Name, Category: r.Category, Difficulty: r.Difficulty, Points: r.Points,
			Progress: r.Progress, Message: r.Message, SubmittedAt: &r.Submitted}
		switch {
		case (r.Status == "queued" || r.Status == "running") && r.Fresh:
			c.State, c.Counts = MineInReview, true
		case r.Status == "completed":
			c.State = MineRejected
		case r.Status == "cancelled":
			c.State = MineCancelled
		default: // failed, or queued/running but stale (interrupted by a restart)
			c.State = MineFailed
			if r.Status != "failed" {
				msg := "La revisión se interrumpió; puedes volver a subir el reto"
				c.Message = &msg
			}
		}
		out.Challenges = append(out.Challenges, c)
	}

	var tpls []struct {
		ID            string     `db:"id"`
		Name          string     `db:"name"`
		Category      *string    `db:"category"`
		Difficulty    *string    `db:"difficulty"`
		Points        *int       `db:"points"`
		AdminDisabled bool       `db:"admin_disabled"`
		PublishedAt   *time.Time `db:"published_at"`
	}
	if err := s.db.SelectContext(ctx, &tpls, `SELECT t.id, t.name, t.category, t.difficulty::text AS difficulty,
		(SELECT max(f.points) FROM flags f WHERE f.template_id = t.id) AS points, t.admin_disabled,
		(SELECT max(r.updated_at) FROM template_reviews r WHERE r.template_id = t.id::text AND r.status = 'completed') AS published_at
		FROM lab_templates t
		WHERE t.author_id::text = $1 AND t.generated_by = 'review' AND t.deleted_at IS NULL
		ORDER BY published_at DESC NULLS LAST, t.name`, u.ID); err != nil {
		return nil, err
	}
	for _, t := range tpls {
		c := MyChallenge{ID: t.ID, Name: t.Name, Category: t.Category, Difficulty: t.Difficulty, Points: t.Points,
			State: MinePublished, Counts: true, CanDelete: true, Progress: 100, PublishedAt: t.PublishedAt}
		// Disabled means an admin decided it cannot be deployed (8C), nothing else: a template that is
		// merely inactive (e.g. while nobody plays it) is still "publicado".
		if t.AdminDisabled {
			c.State = MineDisabled
		}
		out.Challenges = append(out.Challenges, c)
	}
	return out, nil
}

// DeleteOwn deletes one of the user's own community challenges (published or disabled by an admin),
// whatever its age, with the same logical delete as the admin (labs.DeleteTemplate: instances stopped,
// files removed, flags and user_flags kept, so whoever solved it keeps the points). Anything else (not
// theirs, not a community challenge, already deleted, a malformed id) is 404, so the endpoint does not
// confirm that an id exists. A review in progress is cancelled with Cancel (DELETE /labs/community/review/{jobId}), not here. The action is written to
// audit_logs as "community.delete".
func (s *Service) DeleteOwn(ctx context.Context, u httpx.User, id string) (*labs.DeleteResult, error) {
	var own bool
	if err := s.db.GetContext(ctx, &own, `SELECT EXISTS (SELECT 1 FROM lab_templates WHERE id::text = $1
		AND author_id::text = $2 AND generated_by = 'review' AND deleted_at IS NULL)`, id, u.ID); err != nil {
		return nil, err
	}
	if !own {
		return nil, httpx.NotFound("Reto no encontrado")
	}
	res, err := s.labs.DeleteTemplate(ctx, id)
	meta := map[string]any{"template_id": id, "by": "author"}
	if res != nil {
		meta["name"], meta["already_deleted"] = res.Name, res.AlreadyDeleted
		meta["stopped_instances"], meta["removed_files"], meta["kept_files"] = res.StoppedInstances, res.RemovedFiles, res.KeptFiles
	}
	if err != nil {
		meta["error"] = err.Error()
	}
	if _, aerr := s.db.ExecContext(context.WithoutCancel(ctx), `INSERT INTO audit_logs (user_id, action, metadata, actor_role, module, status)
		VALUES ($1, $2, $3, (SELECT role::text FROM users WHERE id = $1), 'retos', 200)`,
		u.ID, "community.delete", db.NewJSON(meta)); aerr != nil {
		slog.Error("audit log failed", "action", "community.delete", "err", aerr)
	}
	return res, err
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
	r.Delete("/review/{jobId}", httpx.H(h.cancel))
	r.Get("/mine", httpx.H(h.mine))
	r.Delete("/{id}", httpx.H(h.deleteOwn))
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

// cancel godoc
//
//	@Summary		Cancelar una revisión en curso (solo su autor o un admin)
//	@Description	Detiene la espera del veredicto: no se publicará nada y el cupo "en revisión" queda libre. La subida
//	@Description	sigue contando para el límite diario. 409 si la revisión ya terminó o se está publicando.
//	@Tags			Comunidad
//	@Security		BearerAuth
//	@Produce		json
//	@Param			jobId	path		string	true	"ID del trabajo"
//	@Success		200		{object}	models.TemplateReview
//	@Failure		404		{object}	httpx.ErrorBody
//	@Failure		409		{object}	httpx.ErrorBody
//	@Router			/labs/community/review/{jobId} [delete]
func (h *CommunityHandler) cancel(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.Cancel(r.Context(), u, chi.URLParam(r, "jobId"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// mine godoc
//
//	@Summary		Mis retos de la comunidad: en revisión, publicados, deshabilitados por un admin, rechazados y fallidos
//	@Description	uploaded/max_uploaded es el cupo (COMMUNITY_UPLOAD_MAX_UPLOADED): cuentan los retos en revisión,
//	@Description	publicados y deshabilitados por un admin; los rechazados, fallidos y eliminados no cuentan.
//	@Tags			Comunidad
//	@Security		BearerAuth
//	@Produce		json
//	@Success		200	{object}	review.MyChallenges
//	@Router			/labs/community/mine [get]
func (h *CommunityHandler) mine(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.Mine(r.Context(), u)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// deleteOwn godoc
//
//	@Summary		Eliminar uno de mis retos de la comunidad (publicado o deshabilitado; borrado lógico)
//	@Description	Solo el autor. Mismo borrado que DELETE /admin/templates/{id}: para sus instancias y borra sus
//	@Description	ficheros; se conservan sus flags y los envíos, así que quien lo resolvió mantiene los puntos.
//	@Description	Una revisión en curso se cancela con DELETE /labs/community/review/{jobId}. 404 si el reto no es del usuario.
//	@Tags			Comunidad
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"ID de la plantilla"
//	@Success		200	{object}	labs.DeleteResult
//	@Failure		404	{object}	httpx.ErrorBody
//	@Router			/labs/community/{id} [delete]
func (h *CommunityHandler) deleteOwn(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.DeleteOwn(r.Context(), u, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}
