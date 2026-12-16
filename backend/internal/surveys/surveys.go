// Package surveys holds the post-challenge satisfaction survey (Phase 14): after a player solves an OFFICIAL
// challenge the frontend offers a short survey they can answer or skip. One row per player and challenge
// (a skip is a row too, so the participation rate is measurable and nobody is asked twice).
//
// The package knows nothing about roles: the player routes sit behind the authentication middleware and the
// summary route is mounted by the caller behind the top-level admin guard. Answers are anonymous in every
// read: no endpoint returns who answered.
package surveys

import (
	"context"
	"net/http"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
)

// Allowed answers. The frontend mirrors them (lib/surveys.ts).
var (
	difficultyAnswers = map[string]bool{"easier": true, "as_stated": true, "harder": true}
	hintsAnswers      = map[string]bool{"none": true, "useful": true, "partial": true, "not_useful": true}
	timeAnswers       = map[string]bool{"less": true, "as_stated": true, "more": true}
)

// MaxComment is the longest optional comment, in characters.
const MaxComment = 500

// SubmitRequest is the body of POST /surveys. With Skipped the answers are ignored (and not stored).
type SubmitRequest struct {
	TemplateID      string `json:"template_id" validate:"required,uuid"`
	Skipped         bool   `json:"skipped"`
	Satisfaction    int    `json:"satisfaction"`
	DifficultyFelt  string `json:"difficulty_felt"`
	HintsUsefulness string `json:"hints_usefulness"`
	TimeFelt        string `json:"time_felt"`
	Comment         string `json:"comment"`
}

// PendingResponse tells whether the survey should be offered for a challenge.
type PendingResponse struct {
	Eligible bool `json:"eligible"`
}

// Service reads and writes the surveys.
type Service struct{ db *sqlx.DB }

func NewService(db *sqlx.DB) *Service { return &Service{db: db} }

// Eligible: an official challenge the player solved and has not answered or skipped yet.
func (s *Service) Eligible(ctx context.Context, userID, templateID string) (bool, error) {
	var ok bool
	err := s.db.GetContext(ctx, &ok, `
		SELECT EXISTS (
			SELECT 1 FROM lab_templates t
			WHERE t.id::text = $2 AND t.generated_by <> 'review' AND t.deleted_at IS NULL
			  AND EXISTS (SELECT 1 FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
			              WHERE uf.user_id::text = $1 AND f.template_id = t.id)
			  AND NOT EXISTS (SELECT 1 FROM challenge_surveys cs WHERE cs.user_id::text = $1 AND cs.template_id = t.id))`,
		userID, templateID)
	return ok, err
}

// Validate checks a body that is not a skip.
func (in *SubmitRequest) Validate() error {
	in.Comment = strings.TrimSpace(in.Comment)
	switch {
	case in.Satisfaction < 1 || in.Satisfaction > 5:
		return httpx.BadRequest("La satisfacción debe ir de 1 a 5")
	case !difficultyAnswers[in.DifficultyFelt]:
		return httpx.BadRequest("Respuesta de dificultad no válida")
	case !hintsAnswers[in.HintsUsefulness]:
		return httpx.BadRequest("Respuesta sobre las pistas no válida")
	case !timeAnswers[in.TimeFelt]:
		return httpx.BadRequest("Respuesta sobre el tiempo no válida")
	case utf8.RuneCountInString(in.Comment) > MaxComment:
		return httpx.BadRequest("El comentario es demasiado largo")
	}
	return nil
}

// Submit stores the answers (or the skip). It refuses a challenge that is not eligible, so a request cannot
// rate a challenge the player never solved, a community one, or answer twice.
func (s *Service) Submit(ctx context.Context, userID string, in SubmitRequest) error {
	if !in.Skipped {
		if err := in.Validate(); err != nil {
			return err
		}
	}
	var exists bool
	if err := s.db.GetContext(ctx, &exists, `SELECT EXISTS (SELECT 1 FROM challenge_surveys WHERE user_id::text = $1 AND template_id::text = $2)`, userID, in.TemplateID); err != nil {
		return err
	}
	if exists {
		return httpx.Conflict("Ya respondiste esta encuesta")
	}
	ok, err := s.Eligible(ctx, userID, in.TemplateID)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.Forbidden("Este reto no admite encuesta")
	}
	if in.Skipped {
		_, err = s.db.ExecContext(ctx, `INSERT INTO challenge_surveys (user_id, template_id, skipped) VALUES ($1::uuid, $2::uuid, true) ON CONFLICT DO NOTHING`, userID, in.TemplateID)
		return err
	}
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO challenge_surveys (user_id, template_id, skipped, satisfaction, difficulty_felt, hints_usefulness, time_felt, comment, hints_revealed)
		VALUES ($1::uuid, $2::uuid, false, $3, $4, $5, $6, NULLIF($7, ''),
		        (SELECT count(*) FROM user_hint_reveals WHERE user_id = $1::uuid AND template_id = $2::uuid))
		ON CONFLICT DO NOTHING`,
		userID, in.TemplateID, in.Satisfaction, in.DifficultyFelt, in.HintsUsefulness, in.TimeFelt, in.Comment)
	return err
}

// ----- admin summary -----

// Summary is what the admin tab draws. Filtered by challenge when TemplateID was asked; `Templates` is always
// the full list (it feeds the filter and the best/worst KPIs).
type Summary struct {
	TemplateID      string            `json:"template_id,omitempty"`
	Answered        int               `json:"answered"`
	Skipped         int               `json:"skipped"`
	Participation   float64           `json:"participation"` // answered / (answered + skipped), 0 when there is nothing
	AvgSatisfaction float64           `json:"avg_satisfaction"`
	Satisfaction    []int             `json:"satisfaction"` // counts for 1..5
	Difficulty      Distribution      `json:"difficulty"`
	Time            Distribution      `json:"time"`
	Hints           HintsDistribution `json:"hints"`
	ByDifficulty    []DifficultyRow   `json:"by_difficulty"`
	Templates       []TemplateRow     `json:"templates"`
	Best            *TemplateRow      `json:"best"`
	Worst           *TemplateRow      `json:"worst"`
	Comments        []CommentRow      `json:"comments"`
}

// Distribution counts the three answers of a scale question (low / as stated / high).
type Distribution struct {
	Low    int `json:"low" db:"low"`
	AsSaid int `json:"as_stated" db:"as_stated"`
	High   int `json:"high" db:"high"`
}

// HintsDistribution counts the answers about the hints.
type HintsDistribution struct {
	None      int `json:"none" db:"none"`
	Useful    int `json:"useful" db:"useful"`
	Partial   int `json:"partial" db:"partial"`
	NotUseful int `json:"not_useful" db:"not_useful"`
}

// DifficultyRow compares, for one assigned difficulty, how it felt and how long it took.
type DifficultyRow struct {
	Difficulty string `json:"difficulty" db:"difficulty"`
	Answered   int    `json:"answered" db:"answered"`
	Easier     int    `json:"easier" db:"easier"`
	AsStated   int    `json:"as_stated" db:"as_stated"`
	Harder     int    `json:"harder" db:"harder"`
	TimeLess   int    `json:"time_less" db:"time_less"`
	TimeAsSaid int    `json:"time_as_stated" db:"time_as_stated"`
	TimeMore   int    `json:"time_more" db:"time_more"`
}

// TemplateRow is one challenge with surveys.
type TemplateRow struct {
	ID         string  `json:"id" db:"id"`
	Name       string  `json:"name" db:"name"`
	Difficulty string  `json:"difficulty" db:"difficulty"`
	Answered   int     `json:"answered" db:"answered"`
	Skipped    int     `json:"skipped" db:"skipped"`
	Avg        float64 `json:"avg_satisfaction" db:"avg"`
}

// CommentRow is an anonymous comment.
type CommentRow struct {
	Template     string `json:"template" db:"template"`
	Satisfaction int    `json:"satisfaction" db:"satisfaction"`
	Comment      string `json:"comment" db:"comment"`
	CreatedAt    string `json:"created_at" db:"created_at"`
}

// Summary builds the numbers; templateID "" means all the official challenges.
func (s *Service) Summary(ctx context.Context, templateID string) (*Summary, error) {
	out := &Summary{TemplateID: templateID, Satisfaction: make([]int, 5), ByDifficulty: []DifficultyRow{}, Templates: []TemplateRow{}, Comments: []CommentRow{}}
	// $1 = '' means every challenge.
	const scope = `($1 = '' OR s.template_id::text = $1)`

	var tot struct {
		Answered int     `db:"answered"`
		Skipped  int     `db:"skipped"`
		Avg      float64 `db:"avg"`
	}
	if err := s.db.GetContext(ctx, &tot, `SELECT count(*) FILTER (WHERE NOT s.skipped) AS answered, count(*) FILTER (WHERE s.skipped) AS skipped,
		COALESCE(avg(s.satisfaction) FILTER (WHERE NOT s.skipped), 0)::float8 AS avg FROM challenge_surveys s WHERE `+scope, templateID); err != nil {
		return nil, err
	}
	out.Answered, out.Skipped, out.AvgSatisfaction = tot.Answered, tot.Skipped, round2(tot.Avg)
	if n := tot.Answered + tot.Skipped; n > 0 {
		out.Participation = round2(float64(tot.Answered) / float64(n))
	}

	var stars []struct {
		N int `db:"n"`
		C int `db:"c"`
	}
	if err := s.db.SelectContext(ctx, &stars, `SELECT s.satisfaction AS n, count(*) AS c FROM challenge_surveys s WHERE NOT s.skipped AND `+scope+` GROUP BY 1`, templateID); err != nil {
		return nil, err
	}
	for _, r := range stars {
		if r.N >= 1 && r.N <= 5 {
			out.Satisfaction[r.N-1] = r.C
		}
	}

	if err := s.db.GetContext(ctx, &out.Difficulty, `SELECT count(*) FILTER (WHERE s.difficulty_felt = 'easier') AS low, count(*) FILTER (WHERE s.difficulty_felt = 'as_stated') AS as_stated,
		count(*) FILTER (WHERE s.difficulty_felt = 'harder') AS high FROM challenge_surveys s WHERE NOT s.skipped AND `+scope, templateID); err != nil {
		return nil, err
	}
	if err := s.db.GetContext(ctx, &out.Time, `SELECT count(*) FILTER (WHERE s.time_felt = 'less') AS low, count(*) FILTER (WHERE s.time_felt = 'as_stated') AS as_stated,
		count(*) FILTER (WHERE s.time_felt = 'more') AS high FROM challenge_surveys s WHERE NOT s.skipped AND `+scope, templateID); err != nil {
		return nil, err
	}
	if err := s.db.GetContext(ctx, &out.Hints, `SELECT count(*) FILTER (WHERE s.hints_usefulness = 'none') AS none, count(*) FILTER (WHERE s.hints_usefulness = 'useful') AS useful,
		count(*) FILTER (WHERE s.hints_usefulness = 'partial') AS partial, count(*) FILTER (WHERE s.hints_usefulness = 'not_useful') AS not_useful
		FROM challenge_surveys s WHERE NOT s.skipped AND `+scope, templateID); err != nil {
		return nil, err
	}
	if err := s.db.SelectContext(ctx, &out.ByDifficulty, `SELECT t.difficulty::text AS difficulty, count(*) AS answered,
		count(*) FILTER (WHERE s.difficulty_felt = 'easier') AS easier, count(*) FILTER (WHERE s.difficulty_felt = 'as_stated') AS as_stated,
		count(*) FILTER (WHERE s.difficulty_felt = 'harder') AS harder, count(*) FILTER (WHERE s.time_felt = 'less') AS time_less,
		count(*) FILTER (WHERE s.time_felt = 'as_stated') AS time_as_stated, count(*) FILTER (WHERE s.time_felt = 'more') AS time_more
		FROM challenge_surveys s JOIN lab_templates t ON t.id = s.template_id WHERE NOT s.skipped AND `+scope+`
		GROUP BY t.difficulty ORDER BY CASE t.difficulty::text WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 WHEN 'hard' THEN 3 ELSE 4 END`, templateID); err != nil {
		return nil, err
	}
	// Every challenge with at least one survey, whatever the filter (it feeds the selector and best/worst).
	if err := s.db.SelectContext(ctx, &out.Templates, `SELECT t.id::text AS id, t.name, t.difficulty::text AS difficulty,
		count(*) FILTER (WHERE NOT s.skipped) AS answered, count(*) FILTER (WHERE s.skipped) AS skipped,
		COALESCE(avg(s.satisfaction) FILTER (WHERE NOT s.skipped), 0)::float8 AS avg
		FROM challenge_surveys s JOIN lab_templates t ON t.id = s.template_id GROUP BY t.id, t.name, t.difficulty ORDER BY t.name`); err != nil {
		return nil, err
	}
	out.Best, out.Worst = bestAndWorst(out.Templates)
	if err := s.db.SelectContext(ctx, &out.Comments, `SELECT t.name AS template, s.satisfaction, s.comment, to_char(s.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
		FROM challenge_surveys s JOIN lab_templates t ON t.id = s.template_id
		WHERE NOT s.skipped AND s.comment IS NOT NULL AND `+scope+` ORDER BY s.created_at DESC LIMIT 20`, templateID); err != nil {
		return nil, err
	}
	return out, nil
}

// bestAndWorst picks the challenges with the highest and lowest average among those that have answers (nil
// when fewer than two, because a single one is both best and worst).
func bestAndWorst(rows []TemplateRow) (best, worst *TemplateRow) {
	var rated []TemplateRow
	for _, r := range rows {
		if r.Answered > 0 {
			r.Avg = round2(r.Avg)
			rated = append(rated, r)
		}
	}
	if len(rated) < 2 {
		return nil, nil
	}
	sort.SliceStable(rated, func(i, j int) bool {
		if rated[i].Avg != rated[j].Avg {
			return rated[i].Avg > rated[j].Avg
		}
		return rated[i].Answered > rated[j].Answered
	})
	b, w := rated[0], rated[len(rated)-1]
	return &b, &w
}

func round2(v float64) float64 { return float64(int(v*100+0.5)) / 100 }

// ----- HTTP -----

// Handler serves the survey endpoints.
type Handler struct{ svc *Service }

func NewHandler(s *Service) *Handler { return &Handler{svc: s} }

// PlayerRoutes: GET /pending?template_id=, POST /. The caller wraps them in the authentication middleware.
func (h *Handler) PlayerRoutes(r chi.Router) {
	r.Get("/pending", httpx.H(h.pending))
	r.Post("/", httpx.H(h.submit))
}

// AdminRoutes: GET /?template_id=. The caller wraps them in the top-level admin guard.
func (h *Handler) AdminRoutes(r chi.Router) {
	r.Get("/", httpx.H(h.summary))
}

// pending godoc
//
//	@Summary	¿Debe ofrecerse la encuesta de este reto?
//	@Tags		surveys
//	@Security	BearerAuth
//	@Param		template_id	query		string	true	"Reto"
//	@Success	200			{object}	PendingResponse
//	@Router		/surveys/pending [get]
func (h *Handler) pending(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	id := r.URL.Query().Get("template_id")
	if !validUUID(id) {
		return httpx.BadRequest("template_id no válido")
	}
	ok, err := h.svc.Eligible(r.Context(), u.ID, id)
	if err != nil {
		return err
	}
	return httpx.OK(w, PendingResponse{Eligible: ok})
}

// submit godoc
//
//	@Summary	Responder u omitir la encuesta de un reto oficial resuelto
//	@Tags		surveys
//	@Security	BearerAuth
//	@Param		body	body	SubmitRequest	true	"Respuestas (o skipped=true)"
//	@Success	201		{object}	map[string]bool
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	403		{object}	httpx.ErrorBody
//	@Failure	409		{object}	httpx.ErrorBody
//	@Router		/surveys [post]
func (h *Handler) submit(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in SubmitRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := h.svc.Submit(r.Context(), u.ID, in); err != nil {
		return err
	}
	return httpx.Created(w, map[string]bool{"ok": true})
}

// summary godoc
//
//	@Summary	Resumen de las encuestas de satisfacción (solo admin)
//	@Tags		admin
//	@Security	BearerAuth
//	@Param		template_id	query		string	false	"Filtrar por reto"
//	@Success	200			{object}	Summary
//	@Failure	403			{object}	httpx.ErrorBody
//	@Router		/admin/surveys [get]
func (h *Handler) summary(w http.ResponseWriter, r *http.Request) error {
	id := r.URL.Query().Get("template_id")
	if id != "" && !validUUID(id) {
		return httpx.BadRequest("template_id no válido")
	}
	out, err := h.svc.Summary(r.Context(), id)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

func validUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, c := range s {
		switch {
		case i == 8 || i == 13 || i == 18 || i == 23:
			if c != '-' {
				return false
			}
		case !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F'):
			return false
		}
	}
	return true
}
