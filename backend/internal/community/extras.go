package community

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

// MaxImageBytes is the largest picture a post may carry (8 MB since Phase 15A: only admins publish pictures).
const MaxImageBytes = 8 << 20

// ActiveWindowMinutes is how recently an admin must have been seen to count as "active".
const ActiveWindowMinutes = 5

// allowedImages are the only content types accepted; the type is decided from the bytes, never from the
// client's file name or declared Content-Type.
var allowedImages = map[string]bool{"image/png": true, "image/jpeg": true, "image/webp": true}

// TopCreator is one row of "USUARIOS DESTACADOS" (Phase 15A): a player and how many challenges they have uploaded.
type TopCreator struct {
	ID              string  `db:"id" json:"id"`
	Nickname        string  `db:"nickname" json:"nickname"`
	ChallengesCount int     `db:"challenges_count" json:"challengesCount"`
	Avatar          *string `db:"avatar" json:"avatar"`
	Badge           *string `db:"badge" json:"badge"`
}

// ActiveAdmin is an admin seen in the last few minutes.
type ActiveAdmin struct {
	ID       string  `db:"id" json:"id"`
	Nickname string  `db:"nickname" json:"nickname"`
	Avatar   *string `db:"avatar" json:"avatar"`
	Badge    *string `db:"badge" json:"badge"`
}

// TopCreators lists the players with most uploaded challenges (published ones, not deleted), ties by nickname.
func (s *Service) TopCreators(ctx context.Context, limit int) ([]TopCreator, error) {
	out := []TopCreator{}
	err := s.db.SelectContext(ctx, &out, `
		SELECT u.id, COALESCE(NULLIF(trim(u.nickname), ''), 'anónimo') AS nickname, COUNT(*)::int AS challenges_count,
			`+equipped("u.id", "avatar", "avatar")+`, `+equipped("u.id", "badge", "badge")+`
		FROM lab_templates t JOIN users u ON u.id = t.author_id
		WHERE t.generated_by = 'review' AND t.deleted_at IS NULL AND u.is_active = true
		GROUP BY u.id, u.nickname
		ORDER BY challenges_count DESC, nickname ASC, u.id
		LIMIT $1`, limit)
	return out, err
}

// AnnounceChallenge creates the automatic Foro post of a challenge that has just been published. Its author is
// the challenge's creator (the post shows their credits); it is idempotent (one post per challenge) and
// best-effort for the caller: a failure here must never undo the publication.
func (s *Service) AnnounceChallenge(ctx context.Context, templateID string) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO community_posts (author_id, title, content, kind, template_id)
		SELECT t.author_id, 'Nuevo reto: ' || t.name,
		       COALESCE(NULLIF(trim(t.description), ''), 'Un nuevo reto de la categoría ' || t.category || ' ya está disponible.'),
		       'auto_challenge', t.id
		FROM lab_templates t
		WHERE t.id::text = $1 AND t.author_id IS NOT NULL AND t.generated_by = 'review'
		ON CONFLICT DO NOTHING`, templateID)
	return err
}

// Unread tells whether there is an official or automatic post the user has not seen (and did not write).
func (s *Service) Unread(ctx context.Context, userID string) (bool, error) {
	var n bool
	err := s.db.GetContext(ctx, &n, `
		SELECT EXISTS (
			SELECT 1 FROM users u
			LEFT JOIN user_forum_seen fs ON fs.user_id = u.id
			JOIN community_posts p ON p.kind IN ('official','auto_challenge') AND p.author_id <> u.id
			                      AND p.created_at > COALESCE(fs.seen_at, u.created_at)
			WHERE u.id::text = $1)`, userID)
	return n, err
}

// MarkSeen records that the user has just opened the Foro.
func (s *Service) MarkSeen(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO user_forum_seen (user_id, seen_at) VALUES ($1, now())
		ON CONFLICT (user_id) DO UPDATE SET seen_at = now()`, userID)
	return err
}

// Touch records that the user is on the platform right now.
func (s *Service) Touch(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO user_presence (user_id, last_seen_at) VALUES ($1, now())
		ON CONFLICT (user_id) DO UPDATE SET last_seen_at = now()`, userID)
	return err
}

// ActiveAdmins lists the admins whose last heartbeat is recent.
func (s *Service) ActiveAdmins(ctx context.Context) ([]ActiveAdmin, error) {
	out := []ActiveAdmin{}
	err := s.db.SelectContext(ctx, &out, `
		SELECT u.id, COALESCE(NULLIF(trim(u.nickname), ''), 'anónimo') AS nickname,
			`+equipped("u.id", "avatar", "avatar")+`, `+equipped("u.id", "badge", "badge")+`
		FROM users u JOIN user_presence pr ON pr.user_id = u.id
		WHERE u.role IN ('moderador','admin') AND u.is_active = true AND pr.last_seen_at > now() - ($1 * interval '1 minute')
		ORDER BY pr.last_seen_at DESC LIMIT 20`, ActiveWindowMinutes)
	return out, err
}

// SetImage stores (or replaces) the picture of a post; only its author may, and only PNG/JPEG/WEBP up to 8 MB.
func (s *Service) SetImage(ctx context.Context, postID, userID string, data []byte) error {
	if len(data) == 0 {
		return httpx.BadRequest("La imagen está vacía")
	}
	if len(data) > MaxImageBytes {
		return httpx.BadRequest("La imagen supera el máximo de 8 MB")
	}
	mime := http.DetectContentType(data)
	if !allowedImages[mime] {
		return httpx.BadRequest("Formato de imagen no permitido: usa PNG, JPG o WEBP")
	}
	var author string
	err := s.db.GetContext(ctx, &author, `SELECT author_id::text FROM community_posts WHERE id::text = $1`, postID)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.NotFound("Post not found")
	}
	if err != nil {
		return err
	}
	if author != userID {
		return httpx.Forbidden("Solo el autor puede añadir una imagen")
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO community_post_images (post_id, mime, data) VALUES ($1,$2,$3)
		ON CONFLICT (post_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data`, postID, mime, data)
	return err
}

// Image returns the stored picture of a post.
func (s *Service) Image(ctx context.Context, postID string) (string, []byte, error) {
	var row struct {
		Mime string `db:"mime"`
		Data []byte `db:"data"`
	}
	err := s.db.GetContext(ctx, &row, `SELECT mime, data FROM community_post_images WHERE post_id::text = $1`, postID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil, httpx.NotFound("Image not found")
	}
	return row.Mime, row.Data, err
}

// topCreators godoc
//
//	@Summary	Top 10 de usuarios con más retos subidos (público)
//	@Tags		Community
//	@Produce	json
//	@Success	200	{array}	TopCreator
//	@Router		/forum/top-creators [get]
func (h *Handler) topCreators(w http.ResponseWriter, r *http.Request) error {
	out, err := h.svc.TopCreators(r.Context(), 10)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// unread godoc
//
//	@Summary	¿Hay publicaciones oficiales o automáticas sin ver? (el "!" del menú)
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	map[string]bool
//	@Router		/forum/unread [get]
func (h *Handler) unread(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	n, err := h.svc.Unread(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"unread": n})
}

// markSeen godoc
//
//	@Summary	Marcar el Foro como visto
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	map[string]bool
//	@Router		/forum/seen [post]
func (h *Handler) markSeen(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.MarkSeen(r.Context(), u.ID); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// presence godoc
//
//	@Summary	Latido de presencia del usuario autenticado
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	map[string]bool
//	@Router		/forum/presence [post]
func (h *Handler) presence(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.Touch(r.Context(), u.ID); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// activeAdmins godoc
//
//	@Summary	Administradores activos ahora mismo (visto en los últimos 5 minutos)
//	@Tags		Community
//	@Produce	json
//	@Success	200	{array}	ActiveAdmin
//	@Router		/forum/active-admins [get]
func (h *Handler) activeAdmins(w http.ResponseWriter, r *http.Request) error {
	out, err := h.svc.ActiveAdmins(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// uploadImage godoc
//
//	@Summary		Añadir una imagen a una publicación propia (PNG, JPG o WEBP, máx. 8 MB)
//	@Tags			Community
//	@Security		BearerAuth
//	@Accept			mpfd
//	@Produce		json
//	@Param			id		path		string	true	"ID de la publicación"
//	@Param			image	formData	file	true	"Imagen"
//	@Success		200		{object}	map[string]bool
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		403		{object}	httpx.ErrorBody
//	@Router			/forum/posts/{id}/image [post]
func (h *Handler) uploadImage(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	r.Body = http.MaxBytesReader(w, r.Body, MaxImageBytes+(256<<10))
	if err := r.ParseMultipartForm(MaxImageBytes + (256 << 10)); err != nil {
		return httpx.BadRequest("La imagen supera el máximo de 8 MB o la petición no es multipart/form-data")
	}
	f, _, err := r.FormFile("image")
	if err != nil {
		return httpx.BadRequest("Falta el campo «image»")
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxImageBytes+1))
	if err != nil {
		return httpx.BadRequest("No se pudo leer la imagen")
	}
	if err := h.svc.SetImage(r.Context(), chi.URLParam(r, "id"), u.ID, data); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// image godoc
//
//	@Summary	Imagen de una publicación (público)
//	@Tags		Community
//	@Produce	image/png,image/jpeg,image/webp
//	@Param		id	path	string	true	"ID de la publicación"
//	@Success	200	{file}	binary
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/forum/posts/{id}/image [get]
func (h *Handler) image(w http.ResponseWriter, r *http.Request) error {
	mime, data, err := h.svc.Image(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	_, err = w.Write(data)
	return err
}

// reactionKinds are the extra reactions besides the like.
var reactionKinds = map[string]bool{"meh": true, "laugh": true}

// React adds or removes the caller's extra reaction on a post.
func (s *Service) React(ctx context.Context, postID, userID, kind string, on bool) error {
	if !reactionKinds[kind] {
		return httpx.BadRequest("kind must be one of the following values: meh, laugh")
	}
	if err := s.postExists(ctx, postID); err != nil {
		return err
	}
	if on {
		_, err := s.db.ExecContext(ctx, `INSERT INTO community_reactions (post_id, user_id, kind) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, postID, userID, kind)
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM community_reactions WHERE post_id::text = $1 AND user_id::text = $2 AND kind = $3`, postID, userID, kind)
	return err
}

// react godoc
//
//	@Summary	Añadir (POST) o quitar (DELETE) una reacción «meh» o «laugh» a una publicación
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id		path		string	true	"ID de la publicación"
//	@Param		kind	path		string	true	"Reacción"	Enums(meh, laugh)
//	@Success	200		{object}	map[string]bool
//	@Failure	400		{object}	httpx.ErrorBody
//	@Router		/forum/posts/{id}/reactions/{kind} [post]
func (h *Handler) react(on bool) httpx.Handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		u, err := httpx.MustUser(r)
		if err != nil {
			return err
		}
		if err := h.svc.React(r.Context(), chi.URLParam(r, "id"), u.ID, chi.URLParam(r, "kind"), on); err != nil {
			return err
		}
		return httpx.OK(w, map[string]bool{"ok": on})
	}
}
