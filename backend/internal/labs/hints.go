package labs

import (
	"context"
	"database/sql"
	"errors"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// HintState is what GET /labs/templates/{id}/hints returns (Phase 8G). Unrevealed hints are never sent.
type HintState struct {
	// Total number of hints of the challenge.
	Total int `json:"total" example:"3"`
	// Revealed: the hints this user has opened, in order (their texts).
	Revealed []string `json:"revealed"`
	// Points: the challenge's full points.
	Points int `json:"points" example:"200"`
	// PointsNow: what solving it now would give (after solving: what it gave).
	PointsNow int `json:"points_now" example:"153"`
	// PointsNext: what solving it would give after revealing one more hint (= PointsNow when none is
	// left or the challenge is solved: hints opened after solving cost nothing).
	PointsNext int `json:"points_next" example:"107"`
	// Solved: the user already solved it (the writeup is then available).
	Solved bool `json:"solved"`
}

// SolutionResponse is the writeup of a challenge (GET /labs/templates/{id}/solution).
type SolutionResponse struct {
	SolutionMD string `json:"solution_md"`
}

// guideTemplate is the part of a live template the hint and solution endpoints need.
type guideTemplate struct {
	Hints      db.HintList `db:"hints"`
	SolutionMD *string     `db:"solution_md"`
	AuthorID   *string     `db:"author_id"`
}

func guideOf(ctx context.Context, q sqlx.QueryerContext, templateID string) (*guideTemplate, error) {
	var g guideTemplate
	err := sqlx.GetContext(ctx, q, &g, `SELECT hints, solution_md, author_id::text AS author_id FROM lab_templates
		WHERE id::text = $1 AND deleted_at IS NULL`, templateID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Template not found")
	}
	return &g, err
}

// HintState returns the caller's hint progress on a template.
func (s *Service) HintState(ctx context.Context, userID, templateID string) (*HintState, error) {
	g, err := guideOf(ctx, s.db, templateID)
	if err != nil {
		return nil, err
	}
	return s.hintState(ctx, s.db, userID, templateID, g.Hints)
}

func (s *Service) hintState(ctx context.Context, q sqlx.QueryerContext, userID, templateID string, hints db.HintList) (*HintState, error) {
	n := len(hints)
	st := &HintState{Total: n, Revealed: []string{}}
	// One flag per template (flags.Create); ORDER BY keeps older multi-flag rows deterministic.
	if err := sqlx.GetContext(ctx, q, &st.Points, `SELECT COALESCE((SELECT points FROM flags WHERE template_id::text = $1
		ORDER BY id LIMIT 1), 0)`, templateID); err != nil {
		return nil, err
	}
	var awarded sql.NullInt64
	err := sqlx.GetContext(ctx, q, &awarded, `SELECT COALESCE(uf.points_awarded, f.points) FROM user_flags uf
		JOIN flags f ON f.id = uf.flag_id WHERE uf.user_id::text = $1 AND f.template_id::text = $2 LIMIT 1`, userID, templateID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	st.Solved = err == nil
	var idx []int
	if err := sqlx.SelectContext(ctx, q, &idx, `SELECT hint_index FROM user_hint_reveals
		WHERE user_id::text = $1 AND template_id::text = $2 AND hint_index < $3 ORDER BY hint_index`, userID, templateID, n); err != nil {
		return nil, err
	}
	for _, i := range idx {
		st.Revealed = append(st.Revealed, hints[i])
	}
	k := len(idx)
	if st.Solved {
		st.PointsNow = int(awarded.Int64)
		st.PointsNext = st.PointsNow
		return st, nil
	}
	st.PointsNow = flags.PenalizedPoints(st.Points, k, n)
	st.PointsNext = st.PointsNow
	if k < n {
		st.PointsNext = flags.PenalizedPoints(st.Points, k+1, n)
	}
	return st, nil
}

// RevealNextHint opens the caller's next hint (hints go in order) and returns the new state. The next
// index is computed and inserted in one statement; the UNIQUE (user, template, index) turns a double
// click into a no-op, so two concurrent requests reveal one hint, not two. With every hint already
// open it changes nothing. On a challenge the unlock rule keeps closed it answers 403 (Phase 8H, the
// user's decision): no hint text leaks and no penalty is recorded before the player may play it.
func (s *Service) RevealNextHint(ctx context.Context, userID, role, templateID string) (*HintState, error) {
	g, err := guideOf(ctx, s.db, templateID)
	if err != nil {
		return nil, err
	}
	if err := s.checkUnlocked(ctx, userID, role, templateID); err != nil {
		return nil, err
	}
	n := len(g.Hints)
	if n == 0 {
		return nil, httpx.BadRequest("Este reto no tiene pistas")
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO user_hint_reveals (user_id, template_id, hint_index)
		SELECT $1::uuid, $2::uuid, next FROM (
			SELECT COALESCE(MAX(hint_index) + 1, 0) AS next FROM user_hint_reveals
			WHERE user_id = $1::uuid AND template_id = $2::uuid) x
		WHERE next < $3
		ON CONFLICT (user_id, template_id, hint_index) DO NOTHING`, userID, templateID, n); err != nil {
		return nil, err
	}
	return s.hintState(ctx, s.db, userID, templateID, g.Hints)
}

// Solution returns a template's writeup to whoever may read it: an admin, the challenge's author, or a
// user who solved it. Anybody else gets 403, so the writeup never reaches a player before solving.
func (s *Service) Solution(ctx context.Context, userID, role, templateID string) (*SolutionResponse, error) {
	g, err := guideOf(ctx, s.db, templateID)
	if err != nil {
		return nil, err
	}
	allowed := models.IsStaff(role) || (g.AuthorID != nil && *g.AuthorID == userID)
	if !allowed {
		if err := s.db.GetContext(ctx, &allowed, `SELECT EXISTS(SELECT 1 FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
			WHERE uf.user_id::text = $1 AND f.template_id::text = $2)`, userID, templateID); err != nil {
			return nil, err
		}
	}
	if !allowed {
		return nil, httpx.Forbidden("Resuelve el reto para ver la guía")
	}
	if g.SolutionMD == nil || *g.SolutionMD == "" {
		return nil, httpx.NotFound("Este reto no tiene guía")
	}
	return &SolutionResponse{SolutionMD: *g.SolutionMD}, nil
}

// resetHintsForReplay clears the user's opened hints on a template they already solved below its full
// points, so a new attempt starts without penalty and can only add the improvement. No-op when the
// template is unsolved (hints stay: the first attempt is still going) or already at full points, and on a
// static-flag template: resending a known flag proves no new solve, so flags.Submit pays no improvement
// there and clearing the hints would only make the challenge look improvable.
func (s *Service) resetHintsForReplay(ctx context.Context, userID, templateID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM user_hint_reveals h WHERE h.user_id::text = $1 AND h.template_id::text = $2
		AND EXISTS (SELECT 1 FROM lab_templates t WHERE t.id::text = $2 AND t.flag_mode = 'dynamic')
		AND EXISTS (SELECT 1 FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
			WHERE uf.user_id::text = $1 AND f.template_id::text = $2 AND COALESCE(uf.points_awarded, f.points) < f.points)`,
		userID, templateID)
	return err
}
