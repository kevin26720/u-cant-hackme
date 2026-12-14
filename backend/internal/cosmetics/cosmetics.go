// Package cosmetics keeps what each player owns and wears of the personalisation catalog (estandarte,
// insignia, avatar, apodo). The catalog is in code; the database holds the player's side: the cosmetics
// they obtained (user_cosmetics) and the one they wear per category (user_equipped_cosmetics).
package cosmetics

import (
	"context"
	"net/http"
	"sort"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
)

// Categories a cosmetic can belong to (the same four sections of the inventory).
const (
	Banner   = "banner"
	Badge    = "badge"
	Avatar   = "avatar"
	Nickname = "nickname"
)

// CreatorBadgeID is the Creador badge: not obtainable from a chest, only held while the player has
// the Creador status.
const CreatorBadgeID = "bd-creador"

// DefaultNicknameID is the "Pantera" apodo every account owns.
const DefaultNicknameID = "nk-pantera"

// catalog maps every cosmetic id to its category. The ids are the ones the frontend catalog uses
// (frontend/src/components/rewards/cosmetics-catalog.ts). Loading the full catalog later means adding
// ids here and there; the tables and the endpoints do not change.
var catalog = map[string]string{
	"bn-1":            Banner,
	"bd-1":            Badge,
	"av-1":            Avatar,
	CreatorBadgeID:    Badge,
	DefaultNicknameID: Nickname,
}

// Categories lists the valid categories.
var Categories = []string{Banner, Badge, Avatar, Nickname}

// CategoryOf returns the category of a cosmetic id ("" when it is not in the catalog).
func CategoryOf(id string) string { return catalog[id] }

// CreatorChecker says whether the player currently has the Creador status (300 points or 3 solved
// challenges). It is injected so this package does not depend on the review service.
type CreatorChecker func(ctx context.Context, userID, role string) (bool, error)

// State is what GET /cosmetics/me answers.
type State struct {
	// Owned are the ids the player has: the defaults, the Creador badge while they have the status,
	// and what they obtained.
	Owned []string `json:"owned"`
	// Equipped maps a category to the id worn in it (a category with nothing worn is absent).
	Equipped map[string]string `json:"equipped"`
}

// EquipRequest is the body of PUT /cosmetics/me/equipped.
type EquipRequest struct {
	// One of banner, badge, avatar, nickname.
	Category string `json:"category" validate:"required,oneof=banner badge avatar nickname"`
	// The cosmetic to wear; null (or absent) takes the category off.
	ID *string `json:"id"`
}

// Service reads and writes a player's cosmetics.
type Service struct {
	db      *sqlx.DB
	creator CreatorChecker
}

// NewService builds the service; `creator` may be nil (then nobody has the Creador badge).
func NewService(d *sqlx.DB, creator CreatorChecker) *Service {
	return &Service{db: d, creator: creator}
}

// owned returns the set of cosmetic ids the player may wear.
func (s *Service) owned(ctx context.Context, userID, role string) (map[string]bool, error) {
	set := map[string]bool{DefaultNicknameID: true}
	var ids []string
	if err := s.db.SelectContext(ctx, &ids, `SELECT cosmetic_id FROM user_cosmetics WHERE user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	for _, id := range ids {
		if _, ok := catalog[id]; ok && id != CreatorBadgeID {
			set[id] = true
		}
	}
	if s.creator != nil {
		ok, err := s.creator(ctx, userID, role)
		if err != nil {
			return nil, err
		}
		if ok {
			set[CreatorBadgeID] = true
		}
	}
	return set, nil
}

// Get returns what the player owns and wears. A worn cosmetic the player no longer owns is left out.
func (s *Service) Get(ctx context.Context, userID, role string) (*State, error) {
	set, err := s.owned(ctx, userID, role)
	if err != nil {
		return nil, err
	}
	rows := []struct {
		Category   string `db:"category"`
		CosmeticID string `db:"cosmetic_id"`
	}{}
	if err := s.db.SelectContext(ctx, &rows, `SELECT category, cosmetic_id FROM user_equipped_cosmetics WHERE user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	st := &State{Owned: make([]string, 0, len(set)), Equipped: map[string]string{}}
	for id := range set {
		st.Owned = append(st.Owned, id)
	}
	sort.Strings(st.Owned)
	for _, r := range rows {
		if set[r.CosmeticID] && catalog[r.CosmeticID] == r.Category {
			st.Equipped[r.Category] = r.CosmeticID
		}
	}
	return st, nil
}

// Equip wears `id` in `category`, or takes the category off when id is nil. The cosmetic must be in the
// catalog, belong to that category and be owned by the player.
func (s *Service) Equip(ctx context.Context, userID, role, category string, id *string) (*State, error) {
	if category != Banner && category != Badge && category != Avatar && category != Nickname {
		return nil, httpx.BadRequest("categoría desconocida")
	}
	if id == nil || *id == "" {
		if _, err := s.db.ExecContext(ctx, `DELETE FROM user_equipped_cosmetics WHERE user_id::text = $1 AND category = $2`, userID, category); err != nil {
			return nil, err
		}
		return s.Get(ctx, userID, role)
	}
	cat, ok := catalog[*id]
	if !ok {
		return nil, httpx.BadRequest("cosmético desconocido")
	}
	if cat != category {
		return nil, httpx.BadRequest("ese cosmético no es de esa categoría")
	}
	set, err := s.owned(ctx, userID, role)
	if err != nil {
		return nil, err
	}
	if !set[*id] {
		return nil, httpx.Forbidden("todavía no tienes ese cosmético")
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO user_equipped_cosmetics (user_id, category, cosmetic_id) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, category) DO UPDATE SET cosmetic_id = EXCLUDED.cosmetic_id, updated_at = now()`, userID, category, *id); err != nil {
		return nil, err
	}
	return s.Get(ctx, userID, role)
}

// Grant gives a player a cosmetic (what a chest will call when it drops one). Idempotent; the Creador
// badge and the default apodo cannot be granted (they are derived).
func (s *Service) Grant(ctx context.Context, userID, cosmeticID, source string) error {
	if _, ok := catalog[cosmeticID]; !ok || cosmeticID == CreatorBadgeID || cosmeticID == DefaultNicknameID {
		return httpx.BadRequest("cosmético no otorgable")
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO user_cosmetics (user_id, cosmetic_id, source) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, userID, cosmeticID, source)
	return err
}

// Handler serves /cosmetics.
type Handler struct {
	svc      *Service
	required func(http.Handler) http.Handler
}

func NewHandler(svc *Service, required func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: svc, required: required}
}

func (h *Handler) Routes(r chi.Router) {
	r.Use(h.required)
	r.Get("/me", httpx.H(h.me))
	r.Put("/me/equipped", httpx.H(h.equip))
}

// me godoc
//
//	@Summary	Cosméticos del usuario: lo que tiene y lo que lleva puesto
//	@Tags		Cosmetics
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	State
//	@Failure	401	{object}	httpx.ErrorBody
//	@Router		/cosmetics/me [get]
func (h *Handler) me(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	st, err := h.svc.Get(r.Context(), u.ID, u.Role)
	if err != nil {
		return err
	}
	return httpx.OK(w, st)
}

// equip godoc
//
//	@Summary	Equipar o desequipar un cosmético (id null = quitar el de esa categoría)
//	@Tags		Cosmetics
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		EquipRequest	true	"Categoría y cosmético"
//	@Success	200		{object}	State
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	401		{object}	httpx.ErrorBody
//	@Failure	403		{object}	httpx.ErrorBody
//	@Router		/cosmetics/me/equipped [put]
func (h *Handler) equip(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in EquipRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	st, err := h.svc.Equip(r.Context(), u.ID, u.Role, in.Category, in.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, st)
}
