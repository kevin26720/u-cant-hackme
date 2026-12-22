// Package flags handles flag submission, hashing and user progress.
package flags

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// Hash returns the SHA-256 hex digest of the trimmed flag.
func Hash(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

// Flag modes of a template (lab_templates.flag_mode).
const (
	ModeStatic  = "static"  // one flag for everybody: flags.flag_hash
	ModeDynamic = "dynamic" // a new flag per container: lab_instances.flag_hash
)

// suffixBytes random bytes (16 hex chars = 64 bits) make a flag unguessable and unique per container.
const suffixBytes = 8

// Generate returns base with a random suffix inside its braces:
// "CTF{c0mm4nd_1nj3ct10n_pwn3d}" -> "CTF{c0mm4nd_1nj3ct10n_pwn3d_9f2a61c04be7d310}".
// A base without a closing brace gets the suffix appended ("base_9f2a...").
func Generate(base string) (string, error) {
	b := make([]byte, suffixBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	suffix := "_" + hex.EncodeToString(b)
	base = strings.TrimSpace(base)
	if strings.HasSuffix(base, "}") && strings.Contains(base, "{") {
		return base[:len(base)-1] + suffix + "}", nil
	}
	return base + suffix, nil
}

type Service struct {
	db       *sqlx.DB
	bitacora *bitacora.Service
	// lockCheck: see SetLockCheck (nil = no unlock check).
	lockCheck  LockCheck
	onSolve    SolveHook
	labRelease LabRelease
}

func NewService(d *sqlx.DB, b *bitacora.Service) *Service { return &Service{db: d, bitacora: b} }

type SubmitRequest struct {
	TemplateID string `json:"templateId" validate:"required,uuid" example:"7d1c0b1e-0000-0000-0000-000000000000"`
	Flag       string `json:"flag" validate:"required" example:"CTF{example_flag}"`
}

type SubmitResponse struct {
	Message string `json:"message" example:"Correct flag!"`
	// Points credited by THIS submission: the full award the first time, only the improvement later.
	Points int `json:"points" example:"100"`
	// Chest is the mystery chest earned ("common" or "special") when this submission reached the full
	// points of the challenge; absent otherwise.
	Chest string `json:"chest,omitempty" enums:"common,special" example:"common"`
	// LabReleased: this solve closed the user's running lab on the challenge (it is being removed in the
	// background), so another one can be opened. False for download challenges, which have no lab.
	LabReleased bool `json:"lab_released" example:"true"`
}

// LockCheck reports whether the skill tree's unlock rule keeps a template closed for a user (Phase 8H;
// labs.Service.Locked). A function, not an import: package labs already imports flags.
type LockCheck func(ctx context.Context, userID, role, templateID string) (bool, error)

// SetLockCheck makes Submit refuse (403) a flag for a challenge the user may not play yet, so a flag
// learned elsewhere cannot mark a locked node solved and open its children (the user's decision, 8H).
// Without it (unit tests) every submission is checked only against the flag.
func (s *Service) SetLockCheck(c LockCheck) { s.lockCheck = c }

// SolveHook is told about every accepted solve (points credited). The events package uses it to count the
// challenge for the live events' tasks (a function, not an import: events must not be imported here).
// Its failure never affects the submission.
type SolveHook func(ctx context.Context, userID, templateID string) error

// SetSolveHook registers the hook run after a flag is accepted.
func (s *Service) SetSolveHook(h SolveHook) { s.onSolve = h }

// LabRelease closes the user's running lab on a template after it is solved and reports whether there was
// one (labs.Service.ReleaseSolved; a function, not an import: package labs already imports flags). The lab
// is removed in the background: a failure there never affects the submission.
type LabRelease func(ctx context.Context, userID, templateID string) (bool, error)

// SetLabRelease makes a correct flag that credits points (the first solve or an improvement) close the
// user's lab on the challenge, so they can open the next one (only one lab runs at a time). Without it (unit tests) the lab is left to expire.
func (s *Service) SetLabRelease(r LabRelease) { s.labRelease = r }

// ErrLocked is the 403 for a flag sent to a locked challenge (same text as labs.ErrLocked).
const ErrLocked = "Reto bloqueado: resuelve uno de sus requisitos o abre un cofre."

func (s *Service) Submit(ctx context.Context, userID, role string, req SubmitRequest) (*SubmitResponse, error) {
	// Any attempt, right or wrong, shows the user is still working on their lab.
	_, _ = s.db.ExecContext(ctx, `UPDATE lab_instances SET last_activity_at = now() WHERE user_id::text = $1 AND status = 'running'`, userID)
	// The author of a community challenge knows its flag: solving it would be free points (Phase 8D).
	var own bool
	if err := s.db.GetContext(ctx, &own, `SELECT EXISTS(SELECT 1 FROM lab_templates WHERE id::text = $1 AND author_id::text = $2)`,
		req.TemplateID, userID); err != nil {
		return nil, err
	}
	if own {
		return nil, httpx.Forbidden("No puedes puntuar en un reto que has subido tú")
	}
	if s.lockCheck != nil {
		locked, err := s.lockCheck(ctx, userID, role, req.TemplateID)
		if err != nil {
			return nil, err
		}
		if locked {
			return nil, httpx.Forbidden(ErrLocked)
		}
	}
	flag, err := s.match(ctx, userID, req.TemplateID, Hash(req.Flag))
	if errors.Is(err, sql.ErrNoRows) {
		// Same answer for a wrong flag and for somebody else's flag: no oracle.
		return nil, httpx.BadRequest("Incorrect flag")
	}
	if err != nil {
		return nil, err
	}
	// A challenge never pays twice: points are not added up across attempts. A later attempt (after
	// "volver a jugar" cleared the hints) pays only the improvement over what is already credited, and
	// once the challenge is at its full points nothing more is paid.
	var prev int
	hadPrev := true
	if err := s.db.GetContext(ctx, &prev, `SELECT COALESCE(points_awarded, $3) FROM user_flags WHERE user_id::text = $1 AND flag_id = $2`,
		userID, flag.ID, flag.Points); errors.Is(err, sql.ErrNoRows) {
		hadPrev = false
	} else if err != nil {
		return nil, err
	}
	// A static flag (forensics, crypto…) is the same on every attempt, so sending it again is a legitimate
	// replay, never an error. Only a dynamic flag (web: one per container) keeps the "already submitted" answer.
	static, err := s.isStatic(ctx, req.TemplateID)
	if err != nil {
		return nil, err
	}
	if hadPrev {
		// An attempt after the first solve pays only an improvement, and only when it proves a new solve.
		// A static flag cannot: the player already knows it, so resending it (with the hints cleared or not)
		// would turn the hint penalty into a delay. It is accepted and pays nothing more.
		if static {
			return s.acceptedReplay(ctx, userID, req.TemplateID), nil
		}
		// A dynamic flag proves it only if it is the flag of this attempt's container (the user's latest lease)
		// and that container was not already used on an earlier attempt (e.g. rejoining the same shared one).
		// An older container's flag is the earlier solve sent again.
		current, err := s.currentAttemptFlag(ctx, userID, req.TemplateID, Hash(req.Flag))
		if err != nil {
			return nil, err
		}
		if !current {
			return nil, httpx.BadRequest("Flag already submitted")
		}
	}
	awarded, err := s.awardedPoints(ctx, userID, req.TemplateID, flag.Points)
	if err != nil {
		return nil, err
	}
	credited, message := awarded, "Correct flag!"
	if hadPrev {
		// Only dynamic flags get here (a static one returned above).
		if awarded <= prev {
			return nil, httpx.BadRequest("Flag already submitted")
		}
		// The guard on points_awarded makes two concurrent improvements credit the difference once.
		res, err := s.db.ExecContext(ctx, `UPDATE user_flags SET points_awarded = $3 WHERE user_id::text = $1 AND flag_id = $2
			AND COALESCE(points_awarded, $4) < $3`, userID, flag.ID, awarded, flag.Points)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil, httpx.BadRequest("Flag already submitted")
		}
		credited, message = awarded-prev, "Score improved!"
	} else if _, err := s.db.ExecContext(ctx, `INSERT INTO user_flags (user_id, flag_id, points_awarded) VALUES ($1, $2, $3)`,
		userID, flag.ID, awarded); err != nil {
		return nil, err
	}
	if err := s.bitacora.AutoLogFlagCapture(ctx, userID, req.TemplateID, "", req.Flag, credited); err != nil {
		slog.Warn("failed to auto-log flag capture in bitácora", "err", err)
	}
	resp := &SubmitResponse{Message: message, Points: credited}
	// Points saved (first solve or an improvement): close the user's lab on this challenge. Never an error
	// for the user.
	if s.labRelease != nil {
		released, err := s.labRelease(ctx, userID, req.TemplateID)
		if err != nil {
			slog.Warn("failed to release the lab after a solve", "user", userID, "template", req.TemplateID, "err", err)
		}
		resp.LabReleased = released && err == nil
	}
	// Full points (no hint taken) earn a mystery chest, once per challenge.
	if flag.Points > 0 && awarded >= flag.Points && prev < flag.Points {
		kind, err := s.grantChest(ctx, userID, req.TemplateID)
		if err != nil {
			slog.Warn("failed to grant the mystery chest", "err", err)
		} else if kind != "" {
			resp.Chest = kind
		}
	}
	if s.onSolve != nil {
		if err := s.onSolve(ctx, userID, req.TemplateID); err != nil {
			slog.Warn("failed to count the solve for the event tasks", "err", err)
		}
	}
	return resp, nil
}

// isStatic says whether the template's flag is the same for everybody on every attempt (not one per container).
func (s *Service) isStatic(ctx context.Context, templateID string) (bool, error) {
	var mode string
	if err := s.db.GetContext(ctx, &mode, `SELECT flag_mode FROM lab_templates WHERE id::text = $1`, templateID); err != nil {
		return false, err
	}
	return mode != ModeDynamic, nil
}

// currentAttemptFlag reports whether hash is the flag of userID's latest lease on templateID (the current
// attempt) and of no earlier lease of theirs there.
func (s *Service) currentAttemptFlag(ctx context.Context, userID, templateID, hash string) (bool, error) {
	var ok bool
	err := s.db.GetContext(ctx, &ok, `
		SELECT COALESCE((
			SELECT last.flag_hash = $3 AND NOT EXISTS (
				SELECT 1 FROM lab_instances o WHERE o.user_id = last.user_id AND o.template_id = last.template_id
					AND o.flag_hash = $3 AND o.id <> last.id AND o.started_at <= last.started_at)
			FROM lab_instances last
			WHERE last.user_id::text = $1 AND last.template_id::text = $2
			ORDER BY last.started_at DESC LIMIT 1), false)`, userID, templateID, hash)
	return ok, err
}

// acceptedReplay answers a correct static flag that earns nothing more: it is accepted, with no new points
// and no chest, and still counts for a live event's tasks (RecordSolve counts a challenge once per event).
func (s *Service) acceptedReplay(ctx context.Context, userID, templateID string) *SubmitResponse {
	if s.onSolve != nil {
		if err := s.onSolve(ctx, userID, templateID); err != nil {
			slog.Warn("failed to count the solve for the event tasks", "err", err)
		}
	}
	return &SubmitResponse{Message: "Correct flag!", Points: 0}
}

// HintPenalty is the share of the points the hints can take away: with every hint revealed a challenge
// still gives 30 % (Phase 8G, the user's decision). PenalizedPoints implements it in integers.
const HintPenalty = 0.7

// PenalizedPoints is round(p × (1 − 0.7 × k / n)) for k of n hints revealed before solving, computed in
// integers (a float can land just below an exact .5 and round the wrong way): p·(10n − 7k) / (10n),
// rounded half up. k is clamped to [0, n] (a rescan can shrink the hint list); without hints, no penalty.
func PenalizedPoints(p, k, n int) int {
	if n <= 0 || k <= 0 || p <= 0 {
		return p
	}
	if k > n {
		k = n
	}
	return (2*p*(10*n-7*k) + 10*n) / (20 * n)
}

// awardedPoints is what a correct first submission earns: the flag's points minus the penalty for the
// hints this user revealed on the template (all of them before this solve: there is only one).
func (s *Service) awardedPoints(ctx context.Context, userID, templateID string, points int) (int, error) {
	var hints db.HintList
	if err := s.db.GetContext(ctx, &hints, `SELECT hints FROM lab_templates WHERE id::text = $1`, templateID); err != nil {
		return 0, err
	}
	var k int
	if err := s.db.GetContext(ctx, &k, `SELECT COUNT(*) FROM user_hint_reveals
		WHERE user_id::text = $1 AND template_id::text = $2 AND hint_index < $3`, userID, templateID, len(hints)); err != nil {
		return 0, err
	}
	return PenalizedPoints(points, k, len(hints)), nil
}

// match returns the template's flags row (points, what user_flags points at) when hash is a
// correct answer for userID, or sql.ErrNoRows.
//   - static templates: hash must be the template's registered flag hash (as before);
//   - dynamic templates: hash must be the flag of a container this user had a lease on, for this
//     template. The registered (static) hash is NOT accepted: it is public in the lab's sources.
//     Another user's flag never matches, so flags cannot be passed around.
func (s *Service) match(ctx context.Context, userID, templateID, hash string) (*models.Flag, error) {
	var mode string
	// A deleted template accepts no new submission (same answer as a wrong flag); a disabled one still
	// does, so whoever was solving it when an admin switched it off can finish.
	if err := s.db.GetContext(ctx, &mode, `SELECT flag_mode FROM lab_templates WHERE id::text = $1 AND deleted_at IS NULL`, templateID); err != nil {
		return nil, err
	}
	var flag models.Flag
	if mode != ModeDynamic {
		err := s.db.GetContext(ctx, &flag, `SELECT * FROM flags WHERE template_id::text = $1 AND flag_hash = $2`, templateID, hash)
		return &flag, err
	}
	err := s.db.GetContext(ctx, &flag, `SELECT f.* FROM flags f WHERE f.template_id::text = $1
		AND EXISTS (SELECT 1 FROM lab_instances i WHERE i.template_id = f.template_id
			AND i.user_id::text = $2 AND i.flag_hash = $3)
		ORDER BY f.id LIMIT 1`, templateID, userID, hash)
	return &flag, err
}

type Submission struct {
	FlagID       string    `db:"flag_id" json:"flagId"`
	TemplateID   string    `db:"template_id" json:"templateId"`
	TemplateName *string   `db:"template_name" json:"templateName"`
	Points       int       `db:"points" json:"points"`
	SubmittedAt  time.Time `db:"submitted_at" json:"submittedAt"`
}

type Progress struct {
	TotalPoints int          `json:"totalPoints"`
	SolvedCount int          `json:"solvedCount"`
	Submissions []Submission `json:"submissions"`
}

func (s *Service) Progress(ctx context.Context, userID string) (*Progress, error) {
	subs := []Submission{}
	err := s.db.SelectContext(ctx, &subs, `
		SELECT uf.flag_id, f.template_id, t.name AS template_name, COALESCE(uf.points_awarded, f.points) AS points, uf.submitted_at
		FROM user_flags uf
		JOIN flags f ON f.id = uf.flag_id
		LEFT JOIN lab_templates t ON t.id = f.template_id
		WHERE uf.user_id::text = $1`, userID)
	if err != nil {
		return nil, err
	}
	total := 0
	for _, sub := range subs {
		total += sub.Points
	}
	// Rewards collected from event tasks are points too (Phase 10C).
	var eventPoints int
	if err := s.db.GetContext(ctx, &eventPoints, `SELECT COALESCE(SUM(points),0)::int FROM event_task_claims WHERE user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	return &Progress{TotalPoints: total + eventPoints, SolvedCount: len(subs), Submissions: subs}, nil
}

// Create stores the hashed flag of a template. A template has ONE flag: a second one would be another
// valid answer with its own points (Submit only refuses the same flag twice), so a player could score
// twice on one challenge. The template row is locked so two concurrent requests cannot both add one.
func (s *Service) Create(ctx context.Context, templateID, raw string, points int) (*models.Flag, error) {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var live bool
	err = tx.GetContext(ctx, &live, `SELECT deleted_at IS NULL FROM lab_templates WHERE id::text = $1 FOR UPDATE`, templateID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !live) {
		return nil, httpx.NotFound("Template not found")
	}
	if err != nil {
		return nil, err
	}
	var has bool
	if err := tx.GetContext(ctx, &has, `SELECT EXISTS(SELECT 1 FROM flags WHERE template_id::text = $1)`, templateID); err != nil {
		return nil, err
	}
	if has {
		return nil, httpx.BadRequest("Este reto ya tiene una flag: un reto solo puede tener una (una segunda daría puntos dos veces)")
	}
	var f models.Flag
	if err := tx.GetContext(ctx, &f, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, $2, $3) RETURNING *`,
		templateID, Hash(raw), points); err != nil {
		return nil, err
	}
	return &f, tx.Commit()
}

type Handler struct {
	svc  *Service
	auth func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth}
}

func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth)
	r.Post("/submit", httpx.H(h.submit))
	r.Get("/progress", httpx.H(h.progress))
}

// submit godoc
//
//	@Summary	Enviar una flag para un reto/plantilla
//	@Tags		Flags
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		SubmitRequest	true	"Flag"
//	@Success	201		{object}	SubmitResponse
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	403		{object}	httpx.ErrorBody	"Reto propio, o bloqueado para el usuario (Fase 8H)"
//	@Router		/flags/submit [post]
func (h *Handler) submit(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req SubmitRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	res, err := h.svc.Submit(r.Context(), u.ID, u.Role, req)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// progress godoc
//
//	@Summary	Obtener el progreso de flags del usuario autenticado
//	@Tags		Flags
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	Progress
//	@Router		/flags/progress [get]
func (h *Handler) progress(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	p, err := h.svc.Progress(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, p)
}
