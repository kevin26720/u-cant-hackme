// Package ranking exposes the global leaderboard.
package ranking

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
)

type Entry struct {
	UserID string `db:"user_id" json:"userId"`
	// Nickname is the public name ("anónimo" without one). The email is never sent: this endpoint is
	// public (finding F5, fixed in Phase 8D).
	Nickname string `db:"nickname" json:"nickname"`
	// TotalPoints is everything the player has ever earned (challenges + event tasks). MonthlyPoints is
	// what they earned in the current month (Quito time): the ranking ("TOP X MENSUAL") orders by it.
	// Neither one is ever reduced when chests are redeemed: spending only lowers the redeemable balance
	// of /recompensas (labs.redeemablePoints, which reads user_chests.cost; this file never does).
	TotalPoints   int `db:"total_points" json:"totalPoints"`
	MonthlyPoints int `db:"monthly_points" json:"monthlyPoints"`
	SolvedCount   int `db:"solved_count" json:"solvedCount"`
	// What the player wears (Phase 11C): ids of the cosmetic catalog, null when nothing is worn in that
	// category. The screens map an id to its artwork; without an avatar they draw the default circle.
	Avatar *string `db:"avatar" json:"avatar"`
	Banner *string `db:"banner" json:"banner"`
	Badge  *string `db:"badge" json:"badge"`
	Apodo  *string `db:"apodo" json:"apodo"`
}

type Handler struct{ db *sqlx.DB }

func NewHandler(d *sqlx.DB) *Handler { return &Handler{db: d} }

func (h *Handler) Routes(r chi.Router) { r.Get("/", httpx.H(h.get)) }

// Periods the ranking can be ordered by.
const (
	periodMonth = "month"
	periodAll   = "all"
)

// monthStartSQL is the first instant of the current month in Quito (America/Guayaquil, UTC-5, no DST),
// the same clock the events use.
const monthStartSQL = `(date_trunc('month', now() AT TIME ZONE 'America/Guayaquil') AT TIME ZONE 'America/Guayaquil')`

// get godoc
//
//	@Summary	Obtener el ranking global (público): por defecto el del mes en curso
//	@Tags		Ranking
//	@Produce	json
//	@Param		limit	query	int		false	"Máximo de filas (1-500)"	default(50)
//	@Param		period	query	string	false	"month (por defecto: puntos del mes, hora de Quito) o all (históricos)"	Enums(month, all)
//	@Success	200	{array}	Entry
//	@Failure	400	{object}	httpx.ErrorBody
//	@Router		/ranking [get]
func (h *Handler) get(w http.ResponseWriter, r *http.Request) error {
	limit := 50
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 && n <= 500 {
			limit = n
		}
	}
	period := r.URL.Query().Get("period")
	switch period {
	case "":
		period = periodMonth
	case periodMonth, periodAll:
	default:
		return httpx.BadRequest("period debe ser month o all")
	}
	// Both kinds of earnings (challenge solves and event-task rewards) are summed as one stream of
	// dated points, so a player who only earned points from an event this month still ranks. Spending
	// (chests redeemed) is not in this stream.
	order, having := "total_points", ""
	if period == periodMonth {
		order, having = "monthly_points", "HAVING COALESCE(SUM(e.pts) FILTER (WHERE e.at >= (SELECT s FROM month)), 0) > 0"
	}
	rows := []Entry{}
	err := h.db.SelectContext(r.Context(), &rows, `
		WITH month AS (SELECT `+monthStartSQL+` AS s),
		earned AS (
			SELECT uf.user_id, COALESCE(uf.points_awarded, f.points) AS pts, 1 AS solved, (uf.submitted_at AT TIME ZONE 'UTC') AS at
			FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
			UNION ALL
			SELECT c.user_id, c.points, 0, c.claimed_at FROM event_task_claims c
		)
		SELECT u.id AS user_id, COALESCE(NULLIF(trim(u.nickname), ''), 'anónimo') AS nickname,
			COALESCE(SUM(e.pts), 0)::int AS total_points,
			COALESCE(SUM(e.pts) FILTER (WHERE e.at >= (SELECT s FROM month)), 0)::int AS monthly_points,
			COALESCE(SUM(e.solved), 0)::int AS solved_count,
			(SELECT cosmetic_id FROM user_equipped_cosmetics q WHERE q.user_id = u.id AND q.category = 'avatar') AS avatar,
			(SELECT cosmetic_id FROM user_equipped_cosmetics q WHERE q.user_id = u.id AND q.category = 'banner') AS banner,
			(SELECT cosmetic_id FROM user_equipped_cosmetics q WHERE q.user_id = u.id AND q.category = 'badge') AS badge,
			(SELECT cosmetic_id FROM user_equipped_cosmetics q WHERE q.user_id = u.id AND q.category = 'nickname') AS apodo
		FROM earned e
		JOIN users u ON u.id = e.user_id
		WHERE u.is_active = true
		GROUP BY u.id, u.nickname
		`+having+`
		ORDER BY `+order+` DESC, total_points DESC, u.id
		LIMIT $1`, limit)
	if err != nil {
		return err
	}
	return httpx.OK(w, rows)
}
