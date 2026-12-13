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
	Nickname    string `db:"nickname" json:"nickname"`
	TotalPoints int    `db:"total_points" json:"totalPoints"`
	SolvedCount int    `db:"solved_count" json:"solvedCount"`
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

// get godoc
//
//	@Summary	Obtener el ranking global (público)
//	@Tags		Ranking
//	@Produce	json
//	@Param		limit	query	int	false	"Máximo de filas (1-500)"	default(50)
//	@Success	200	{array}	Entry
//	@Router		/ranking [get]
func (h *Handler) get(w http.ResponseWriter, r *http.Request) error {
	limit := 50
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 && n <= 500 {
			limit = n
		}
	}
	rows := []Entry{}
	err := h.db.SelectContext(r.Context(), &rows, `
		SELECT u.id AS user_id, COALESCE(NULLIF(trim(u.nickname), ''), 'anónimo') AS nickname,
			(COALESCE(SUM(COALESCE(uf.points_awarded, f.points)),0)
				+ COALESCE((SELECT SUM(c.points) FROM event_task_claims c WHERE c.user_id = u.id),0))::int AS total_points, COUNT(uf.id)::int AS solved_count,
			(SELECT cosmetic_id FROM user_equipped_cosmetics e WHERE e.user_id = u.id AND e.category = 'avatar') AS avatar,
			(SELECT cosmetic_id FROM user_equipped_cosmetics e WHERE e.user_id = u.id AND e.category = 'banner') AS banner,
			(SELECT cosmetic_id FROM user_equipped_cosmetics e WHERE e.user_id = u.id AND e.category = 'badge') AS badge,
			(SELECT cosmetic_id FROM user_equipped_cosmetics e WHERE e.user_id = u.id AND e.category = 'nickname') AS apodo
		FROM user_flags uf
		JOIN users u ON u.id = uf.user_id
		JOIN flags f ON f.id = uf.flag_id
		WHERE u.is_active = true
		GROUP BY u.id, u.nickname
		ORDER BY total_points DESC
		LIMIT $1`, limit)
	if err != nil {
		return err
	}
	return httpx.OK(w, rows)
}
