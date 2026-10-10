// Package koth implements King-of-the-Hill arenas, scoring and leaderboards.
package koth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

type CreateArenaRequest struct {
	Name                 string  `json:"name" validate:"required" example:"KoTH Web Arena 01"`
	TemplateID           *string `json:"templateId" example:"lab-template-uuid"`
	ScoreIntervalSeconds *int    `json:"scoreIntervalSeconds" validate:"omitempty,min=10" example:"60"`
	PointsPerInterval    *int    `json:"pointsPerInterval" validate:"omitempty,min=1" example:"10"`
}

type VerifyFlagRequest struct {
	Flag string `json:"flag" validate:"required" example:"CTF{arena_control_verified}"`
}

type Service struct{ db *sqlx.DB }

func NewService(d *sqlx.DB) *Service { return &Service{db: d} }

func (s *Service) CreateArena(ctx context.Context, req CreateArenaRequest) (*models.KothArena, error) {
	interval, points := 60, 10
	if req.ScoreIntervalSeconds != nil {
		interval = *req.ScoreIntervalSeconds
	}
	if req.PointsPerInterval != nil {
		points = *req.PointsPerInterval
	}
	var a models.KothArena
	err := s.db.GetContext(ctx, &a, `INSERT INTO koth_arenas (name, template_id, score_interval_seconds, points_per_interval, is_active)
		VALUES ($1,$2,$3,$4,true) RETURNING *`, req.Name, req.TemplateID, interval, points)
	return &a, err
}

func (s *Service) ListArenas(ctx context.Context) ([]models.KothArena, error) {
	rows := []models.KothArena{}
	err := s.db.SelectContext(ctx, &rows, `SELECT * FROM koth_arenas ORDER BY created_at DESC`)
	return rows, err
}

func (s *Service) arena(ctx context.Context, id string) (*models.KothArena, error) {
	var a models.KothArena
	err := s.db.GetContext(ctx, &a, `SELECT * FROM koth_arenas WHERE id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Arena not found")
	}
	return &a, err
}

func (s *Service) participant(ctx context.Context, arenaID, userID string) (*models.KothParticipant, error) {
	var p models.KothParticipant
	err := s.db.GetContext(ctx, &p, `SELECT id, arena_id, user_id, flag_verified_at FROM koth_participants WHERE arena_id = $1 AND user_id = $2`, arenaID, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &p, err
}

func (s *Service) getOrCreateParticipant(ctx context.Context, arenaID, userID string) (*models.KothParticipant, error) {
	var p models.KothParticipant
	err := s.db.GetContext(ctx, &p, `INSERT INTO koth_participants (arena_id, user_id) VALUES ($1,$2)
		ON CONFLICT (arena_id, user_id) DO UPDATE SET updated_at = koth_participants.updated_at
		RETURNING id, arena_id, user_id, flag_verified_at`, arenaID, userID)
	return &p, err
}

func (s *Service) logEvent(ctx context.Context, arenaID string, userID *string, action string, points int) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO koth_control_events (arena_id, user_id, action, points_awarded) VALUES ($1,$2,$3,$4)`,
		arenaID, userID, action, points)
	return err
}

func (s *Service) save(ctx context.Context, a *models.KothArena) error {
	return s.db.GetContext(ctx, a, `UPDATE koth_arenas SET current_controller_user_id=$2, controller_since=$3, updated_at=now()
		WHERE id = $1 RETURNING *`, a.ID, a.CurrentControllerUserID, a.ControllerSince)
}

type ArenaMessage struct {
	Message string            `json:"message"`
	Arena   *models.KothArena `json:"arena,omitempty"`
}

func (s *Service) Claim(ctx context.Context, arenaID, userID string) (*ArenaMessage, error) {
	a, err := s.arena(ctx, arenaID)
	if err != nil {
		return nil, err
	}
	if !a.IsActive {
		return nil, httpx.BadRequest("Arena is not active")
	}
	if err := s.accrue(ctx, a); err != nil {
		return nil, err
	}
	if _, err := s.getOrCreateParticipant(ctx, a.ID, userID); err != nil {
		return nil, err
	}
	if a.CurrentControllerUserID != nil && *a.CurrentControllerUserID == userID {
		_ = s.logEvent(ctx, a.ID, &userID, "heartbeat", 0)
		return &ArenaMessage{Message: "Already controlling arena", Arena: a}, nil
	}
	now := time.Now()
	a.CurrentControllerUserID = &userID
	a.ControllerSince = &now
	if err := s.save(ctx, a); err != nil {
		return nil, err
	}
	_ = s.logEvent(ctx, a.ID, &userID, "claim", 0)
	return &ArenaMessage{Message: "Arena claimed", Arena: a}, nil
}

func (s *Service) isController(a *models.KothArena, userID string) bool {
	return a.CurrentControllerUserID != nil && *a.CurrentControllerUserID == userID
}

func (s *Service) Heartbeat(ctx context.Context, arenaID, userID string) (*ArenaMessage, error) {
	a, err := s.arena(ctx, arenaID)
	if err != nil {
		return nil, err
	}
	if !s.isController(a, userID) {
		return nil, httpx.BadRequest("You do not control this arena")
	}
	_ = s.logEvent(ctx, a.ID, &userID, "heartbeat", 0)
	return &ArenaMessage{Message: "Heartbeat accepted"}, nil
}

func (s *Service) Release(ctx context.Context, arenaID, userID string) (*ArenaMessage, error) {
	a, err := s.arena(ctx, arenaID)
	if err != nil {
		return nil, err
	}
	if !s.isController(a, userID) {
		return nil, httpx.BadRequest("You do not control this arena")
	}
	if err := s.accrue(ctx, a); err != nil {
		return nil, err
	}
	a.CurrentControllerUserID, a.ControllerSince = nil, nil
	if err := s.save(ctx, a); err != nil {
		return nil, err
	}
	_ = s.logEvent(ctx, a.ID, &userID, "release", 0)
	return &ArenaMessage{Message: "Arena released"}, nil
}

type VerifyResponse struct {
	Message    string     `json:"message"`
	Verified   bool       `json:"verified"`
	VerifiedAt *time.Time `json:"verifiedAt"`
}

func (s *Service) VerifyFlag(ctx context.Context, arenaID, userID, raw string) (*VerifyResponse, error) {
	a, err := s.arena(ctx, arenaID)
	if err != nil {
		return nil, err
	}
	if !s.isController(a, userID) {
		return nil, httpx.BadRequest("Claim the arena before verifying flag")
	}
	if a.TemplateID == nil || *a.TemplateID == "" {
		return nil, httpx.BadRequest("Arena has no template flag configured")
	}
	p, err := s.getOrCreateParticipant(ctx, a.ID, userID)
	if err != nil {
		return nil, err
	}
	if p.FlagVerifiedAt != nil {
		return &VerifyResponse{Message: "Flag already verified for this arena", Verified: true, VerifiedAt: p.FlagVerifiedAt}, nil
	}
	var ok bool
	if err := s.db.GetContext(ctx, &ok, `SELECT EXISTS(SELECT 1 FROM flags WHERE template_id::text = $1 AND flag_hash = $2)`,
		*a.TemplateID, flags.Hash(raw)); err != nil {
		return nil, err
	}
	if !ok {
		return nil, httpx.BadRequest("Incorrect KoTH flag")
	}
	var at time.Time
	if err := s.db.GetContext(ctx, &at, `UPDATE koth_participants SET flag_verified_at = now(), updated_at = now() WHERE id = $1 RETURNING flag_verified_at`, p.ID); err != nil {
		return nil, err
	}
	return &VerifyResponse{Message: "KoTH flag verified. Scoring is now enabled.", Verified: true, VerifiedAt: &at}, nil
}

type MyStatus struct {
	ArenaID                 string     `json:"arenaId"`
	IsController            bool       `json:"isController"`
	IsVerified              bool       `json:"isVerified"`
	CanScore                bool       `json:"canScore"`
	VerifiedAt              *time.Time `json:"verifiedAt"`
	CurrentControllerUserID *string    `json:"currentControllerUserId"`
}

func (s *Service) MyStatus(ctx context.Context, arenaID, userID string) (*MyStatus, error) {
	a, err := s.arena(ctx, arenaID)
	if err != nil {
		return nil, err
	}
	p, err := s.participant(ctx, a.ID, userID)
	if err != nil {
		return nil, err
	}
	ctrl := s.isController(a, userID)
	var verifiedAt *time.Time
	if p != nil {
		verifiedAt = p.FlagVerifiedAt
	}
	ver := verifiedAt != nil
	return &MyStatus{ArenaID: a.ID, IsController: ctrl, IsVerified: ver, CanScore: ctrl && ver,
		VerifiedAt: verifiedAt, CurrentControllerUserID: a.CurrentControllerUserID}, nil
}

type LeaderboardEntry struct {
	Rank        int       `json:"rank"`
	UserID      string    `json:"userId"`
	TotalPoints int       `json:"totalPoints"`
	HoldSeconds int       `json:"holdSeconds"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

func (s *Service) Leaderboard(ctx context.Context, arenaID string) ([]LeaderboardEntry, error) {
	if _, err := s.arena(ctx, arenaID); err != nil {
		return nil, err
	}
	var scores []models.KothScore
	if err := s.db.SelectContext(ctx, &scores, `SELECT id, arena_id, user_id, total_points, hold_seconds, updated_at FROM koth_scores
		WHERE arena_id = $1 ORDER BY total_points DESC, hold_seconds DESC, updated_at ASC`, arenaID); err != nil {
		return nil, err
	}
	out := make([]LeaderboardEntry, len(scores))
	for i, sc := range scores {
		out[i] = LeaderboardEntry{Rank: i + 1, UserID: sc.UserID, TotalPoints: sc.TotalPoints, HoldSeconds: sc.HoldSeconds, UpdatedAt: sc.UpdatedAt}
	}
	return out, nil
}

// accrue awards points to the current controller for whole elapsed intervals.
func (s *Service) accrue(ctx context.Context, a *models.KothArena) error {
	if a.CurrentControllerUserID == nil || a.ControllerSince == nil {
		return nil
	}
	uid := *a.CurrentControllerUserID
	p, err := s.participant(ctx, a.ID, uid)
	if err != nil {
		return err
	}
	if p == nil || p.FlagVerifiedAt == nil {
		return s.logEvent(ctx, a.ID, &uid, "tick", 0)
	}
	elapsed := int(time.Since(*a.ControllerSince).Seconds())
	if elapsed < a.ScoreIntervalSeconds {
		return nil
	}
	intervals := elapsed / a.ScoreIntervalSeconds
	points := intervals * a.PointsPerInterval
	secs := intervals * a.ScoreIntervalSeconds
	if _, err := s.db.ExecContext(ctx, `INSERT INTO koth_scores (arena_id, user_id, total_points, hold_seconds) VALUES ($1,$2,$3,$4)
		ON CONFLICT (arena_id, user_id) DO UPDATE SET total_points = koth_scores.total_points + EXCLUDED.total_points,
		hold_seconds = koth_scores.hold_seconds + EXCLUDED.hold_seconds, updated_at = now()`, a.ID, uid, points, secs); err != nil {
		return err
	}
	next := a.ControllerSince.Add(time.Duration(secs) * time.Second)
	a.ControllerSince = &next
	if err := s.save(ctx, a); err != nil {
		return err
	}
	return s.logEvent(ctx, a.ID, &uid, "tick", points)
}

// Run accrues points for every active arena once a minute.
func (s *Service) Run(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			var arenas []models.KothArena
			if err := s.db.SelectContext(ctx, &arenas, `SELECT * FROM koth_arenas WHERE is_active = true`); err != nil {
				slog.Warn("koth tick: list arenas failed", "err", err)
				continue
			}
			for i := range arenas {
				if err := s.accrue(ctx, &arenas[i]); err != nil {
					slog.Warn("koth tick failed", "arena", arenas[i].ID, "err", err)
				}
			}
		}
	}
}

// ----- HTTP -----

type Handler struct {
	svc   *Service
	auth  func(http.Handler) http.Handler
	admin func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth, admin func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth, admin: admin}
}

func (h *Handler) Routes(r chi.Router) {
	r.With(h.auth, h.admin).Post("/arenas", httpx.H(h.create))
	r.Get("/arenas", httpx.H(h.list))
	r.With(h.auth).Post("/arenas/{id}/claim", httpx.H(h.claim))
	r.With(h.auth).Post("/arenas/{id}/heartbeat", httpx.H(h.heartbeat))
	r.With(h.auth).Post("/arenas/{id}/release", httpx.H(h.release))
	r.With(h.auth).Post("/arenas/{id}/verify-flag", httpx.H(h.verify))
	r.With(h.auth).Get("/arenas/{id}/me", httpx.H(h.me))
	r.Get("/arenas/{id}/leaderboard", httpx.H(h.leaderboard))
}

// create godoc
//
//	@Summary	Crear una arena King of the Hill (admin)
//	@Tags		KoTH
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		CreateArenaRequest	true	"Arena"
//	@Success	201		{object}	models.KothArena
//	@Router		/koth/arenas [post]
func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	var req CreateArenaRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	a, err := h.svc.CreateArena(r.Context(), req)
	if err != nil {
		return err
	}
	return httpx.Created(w, a)
}

// list godoc
//
//	@Summary	Listar arenas KotH (público)
//	@Tags		KoTH
//	@Produce	json
//	@Success	200	{array}	models.KothArena
//	@Router		/koth/arenas [get]
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	a, err := h.svc.ListArenas(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, a)
}

// claim godoc
//
//	@Summary	Reclamar la colina de una arena
//	@Tags		KoTH
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la arena"
//	@Success	201	{object}	ArenaMessage
//	@Router		/koth/arenas/{id}/claim [post]
func (h *Handler) claim(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.Claim(r.Context(), chi.URLParam(r, "id"), u.ID)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// heartbeat godoc
//
//	@Summary	Enviar heartbeat para mantener la colina
//	@Tags		KoTH
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la arena"
//	@Success	201	{object}	ArenaMessage
//	@Router		/koth/arenas/{id}/heartbeat [post]
func (h *Handler) heartbeat(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.Heartbeat(r.Context(), chi.URLParam(r, "id"), u.ID)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// release godoc
//
//	@Summary	Liberar la colina
//	@Tags		KoTH
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la arena"
//	@Success	201	{object}	ArenaMessage
//	@Router		/koth/arenas/{id}/release [post]
func (h *Handler) release(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.Release(r.Context(), chi.URLParam(r, "id"), u.ID)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// verify godoc
//
//	@Summary	Verificar la flag de la arena
//	@Tags		KoTH
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string				true	"ID de la arena"
//	@Param		body	body		VerifyFlagRequest	true	"Flag"
//	@Success	201		{object}	VerifyResponse
//	@Router		/koth/arenas/{id}/verify-flag [post]
func (h *Handler) verify(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req VerifyFlagRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	res, err := h.svc.VerifyFlag(r.Context(), chi.URLParam(r, "id"), u.ID, req.Flag)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// me godoc
//
//	@Summary	Estado del usuario en la arena
//	@Tags		KoTH
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la arena"
//	@Success	200	{object}	MyStatus
//	@Router		/koth/arenas/{id}/me [get]
func (h *Handler) me(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.svc.MyStatus(r.Context(), chi.URLParam(r, "id"), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// leaderboard godoc
//
//	@Summary	Tabla de posiciones de la arena (público)
//	@Tags		KoTH
//	@Produce	json
//	@Param		id	path		string	true	"ID de la arena"
//	@Success	200	{array}		LeaderboardEntry
//	@Router		/koth/arenas/{id}/leaderboard [get]
func (h *Handler) leaderboard(w http.ResponseWriter, r *http.Request) error {
	res, err := h.svc.Leaderboard(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}
