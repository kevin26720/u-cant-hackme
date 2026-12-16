// Package community implements posts, comments, likes and tags.
package community

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"
	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

type CreatePostRequest struct {
	// Title is optional: without one it is taken from the first line of the content.
	Title   string   `json:"title" validate:"omitempty,min=5,max=140" example:"Nueva técnica de bypass JWT en laboratorios CTF"`
	Content string   `json:"content" validate:"required,min=10,max=5000" example:"Comparto hallazgos sobre validación insegura en JWT..."`
	Tags    []string `json:"tags" example:"jwt,web,auth"`
	// Category is required for an official post: news, fix, event, reward or update.
	Category string `json:"category" validate:"omitempty,oneof=news fix event reward update" enums:"news,fix,event,reward,update"`
}

// MaxContentChars is the longest official post (the validate tag above says the same).
const MaxContentChars = 5000

type CreateCommentRequest struct {
	Content string `json:"content" validate:"required,min=2,max=2000" example:"Excelente aporte, ¿probaste con token sin firma?"`
}

type PostOut struct {
	models.CommunityPost
	LikesCount    int  `json:"likesCount"`
	CommentsCount int  `json:"commentsCount"`
	LikedByMe     bool `json:"likedByMe"`
	// Reactions counts the extra reactions ("meh", "laugh"); MyReactions are the ones the caller has pressed.
	Reactions   map[string]int `json:"reactions"`
	MyReactions []string       `json:"myReactions"`
}

type PostDetail struct {
	PostOut
	Comments []models.CommunityComment `json:"comments"`
}

type PostPage struct {
	Items []PostOut `json:"items"`
	Page  int       `json:"page"`
	Limit int       `json:"limit"`
	Total int       `json:"total"`
	Pages int       `json:"pages"`
}

type Service struct{ db *sqlx.DB }

func NewService(d *sqlx.DB) *Service { return &Service{db: d} }

type postRow struct {
	ID           string    `db:"id"`
	AuthorID     string    `db:"author_id"`
	Title        string    `db:"title"`
	Content      string    `db:"content"`
	IsPinned     bool      `db:"is_pinned"`
	ViewsCount   int       `db:"views_count"`
	CreatedAt    time.Time `db:"created_at"`
	UpdatedAt    time.Time `db:"updated_at"`
	AuthorNick   string    `db:"author_nickname"`
	AuthorAvatar *string   `db:"author_avatar"`
	AuthorBadge  *string   `db:"author_badge"`
	HasImage     bool      `db:"has_image"`
	Kind         string    `db:"kind"`
	Category     *string   `db:"category"`
	TemplateID   *string   `db:"template_id"`
	ChName       *string   `db:"challenge_name"`
	ChDifficulty *string   `db:"challenge_difficulty"`
	ChAvailable  bool      `db:"challenge_available"`
}

// equipped is the SQL for the cosmetic id an author has equipped in one category.
func equipped(userCol, category, alias string) string {
	return "(SELECT cosmetic_id FROM user_equipped_cosmetics q WHERE q.user_id = " + userCol + " AND q.category = '" + category + "') AS " + alias
}

// postCols is the SELECT list shared by the feed and the single-post query (needs p = posts, a = users).
var postCols = `p.id, p.author_id, p.title, p.content, p.is_pinned, p.views_count, p.created_at, p.updated_at,
	COALESCE(NULLIF(trim(a.nickname), ''), 'anónimo') AS author_nickname, ` +
	equipped("a.id", "avatar", "author_avatar") + `, ` + equipped("a.id", "badge", "author_badge") + `,
	EXISTS (SELECT 1 FROM community_post_images i WHERE i.post_id = p.id) AS has_image,
	p.kind, p.category, p.template_id::text AS template_id, t.name AS challenge_name, t.difficulty::text AS challenge_difficulty,
	(t.id IS NOT NULL AND t.deleted_at IS NULL AND t.is_active AND NOT t.admin_disabled) AS challenge_available`

// postFrom is the FROM clause shared by the feed and the single-post query.
const postFrom = `community_posts p JOIN users a ON a.id = p.author_id LEFT JOIN lab_templates t ON t.id = p.template_id`

func (r postRow) toModel() models.CommunityPost {
	var ch *models.ChallengeRef
	if r.TemplateID != nil && r.ChName != nil {
		ch = &models.ChallengeRef{ID: *r.TemplateID, Name: *r.ChName, Difficulty: derefS(r.ChDifficulty), Available: r.ChAvailable}
	}
	return models.CommunityPost{
		Kind: r.Kind, Category: derefS(r.Category), Challenge: ch,
		ID: r.ID, AuthorID: r.AuthorID, Title: r.Title, Content: r.Content, IsPinned: r.IsPinned,
		ViewsCount: r.ViewsCount, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		Author: models.AuthorRef{ID: r.AuthorID, Nickname: r.AuthorNick, Avatar: r.AuthorAvatar, Badge: r.AuthorBadge},
		Tags:   []models.TagRef{}, HasImage: r.HasImage,
	}
}

type PostQuery struct {
	Q, Tag string
	Page   int
	Limit  int
	Sort   string
}

func (s *Service) Posts(ctx context.Context, q PostQuery, currentUser string) (*PostPage, error) {
	where := []string{"1=1"}
	args := []any{}
	if t := strings.TrimSpace(q.Q); t != "" {
		args = append(args, "%"+t+"%")
		where = append(where, fmt.Sprintf("(p.title ILIKE $%d OR p.content ILIKE $%d)", len(args), len(args)))
	}
	if t := strings.TrimSpace(q.Tag); t != "" {
		args = append(args, strings.ToLower(t))
		where = append(where, fmt.Sprintf(`EXISTS (SELECT 1 FROM community_post_tags pt JOIN community_tags t ON t.id = pt.tag_id
			WHERE pt.post_id = p.id AND t.slug = $%d)`, len(args)))
	}
	cond := strings.Join(where, " AND ")

	var total int
	if err := s.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM community_posts p WHERE `+cond, args...); err != nil {
		return nil, err
	}
	order := "p.created_at DESC"
	if q.Sort == "popular" {
		order = `(SELECT COUNT(1) FROM community_likes cl WHERE cl.post_id = p.id) DESC,
			(SELECT COUNT(1) FROM community_comments cc WHERE cc.post_id = p.id) DESC, p.created_at DESC`
	}
	args = append(args, q.Limit, (q.Page-1)*q.Limit)
	var rows []postRow
	err := s.db.SelectContext(ctx, &rows, fmt.Sprintf(`
		SELECT %s
		FROM %s
		WHERE %s ORDER BY %s LIMIT $%d OFFSET $%d`, postCols, postFrom, cond, order, len(args)-1, len(args)), args...)
	if err != nil {
		return nil, err
	}
	items, err := s.decorate(ctx, rows, currentUser)
	if err != nil {
		return nil, err
	}
	return &PostPage{Items: items, Page: q.Page, Limit: q.Limit, Total: total,
		Pages: int(math.Ceil(float64(total) / float64(q.Limit)))}, nil
}

func (s *Service) decorate(ctx context.Context, rows []postRow, currentUser string) ([]PostOut, error) {
	out := make([]PostOut, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	type cnt struct {
		PostID string `db:"post_id"`
		Count  int    `db:"c"`
	}
	var likes, comments []cnt
	if err := s.db.SelectContext(ctx, &likes, `SELECT post_id::text AS post_id, COUNT(1)::int AS c FROM community_likes WHERE post_id::text = ANY($1) GROUP BY post_id`, ids); err != nil {
		return nil, err
	}
	if err := s.db.SelectContext(ctx, &comments, `SELECT post_id::text AS post_id, COUNT(1)::int AS c FROM community_comments WHERE post_id::text = ANY($1) GROUP BY post_id`, ids); err != nil {
		return nil, err
	}
	lm, cm := map[string]int{}, map[string]int{}
	for _, l := range likes {
		lm[l.PostID] = l.Count
	}
	for _, c := range comments {
		cm[c.PostID] = c.Count
	}
	liked := map[string]bool{}
	if currentUser != "" {
		var lr []string
		if err := s.db.SelectContext(ctx, &lr, `SELECT post_id::text FROM community_likes WHERE user_id::text = $1 AND post_id::text = ANY($2)`, currentUser, ids); err != nil {
			return nil, err
		}
		for _, id := range lr {
			liked[id] = true
		}
	}
	rc := map[string]map[string]int{}
	var reacts []struct {
		PostID string `db:"post_id"`
		Kind   string `db:"kind"`
		Count  int    `db:"c"`
	}
	if err := s.db.SelectContext(ctx, &reacts, `SELECT post_id::text AS post_id, kind, COUNT(1)::int AS c FROM community_reactions WHERE post_id::text = ANY($1) GROUP BY post_id, kind`, ids); err != nil {
		return nil, err
	}
	for _, x := range reacts {
		if rc[x.PostID] == nil {
			rc[x.PostID] = map[string]int{}
		}
		rc[x.PostID][x.Kind] = x.Count
	}
	mine := map[string][]string{}
	if currentUser != "" {
		var mr []struct {
			PostID string `db:"post_id"`
			Kind   string `db:"kind"`
		}
		if err := s.db.SelectContext(ctx, &mr, `SELECT post_id::text AS post_id, kind FROM community_reactions WHERE user_id::text = $1 AND post_id::text = ANY($2)`, currentUser, ids); err != nil {
			return nil, err
		}
		for _, x := range mr {
			mine[x.PostID] = append(mine[x.PostID], x.Kind)
		}
	}
	type tagRow struct {
		PostID string `db:"post_id"`
		ID     string `db:"id"`
		Name   string `db:"name"`
		Slug   string `db:"slug"`
	}
	var tags []tagRow
	if err := s.db.SelectContext(ctx, &tags, `SELECT pt.post_id::text AS post_id, t.id, t.name, t.slug FROM community_post_tags pt
		JOIN community_tags t ON t.id = pt.tag_id WHERE pt.post_id::text = ANY($1) ORDER BY t.name`, ids); err != nil {
		return nil, err
	}
	tm := map[string][]models.TagRef{}
	for _, t := range tags {
		tm[t.PostID] = append(tm[t.PostID], models.TagRef{ID: t.ID, Name: t.Name, Slug: t.Slug})
	}
	for _, r := range rows {
		m := r.toModel()
		if t, ok := tm[r.ID]; ok {
			m.Tags = t
		}
		reactions := map[string]int{"meh": rc[r.ID]["meh"], "laugh": rc[r.ID]["laugh"]}
		my := mine[r.ID]
		if my == nil {
			my = []string{}
		}
		out = append(out, PostOut{CommunityPost: m, LikesCount: lm[r.ID], CommentsCount: cm[r.ID], LikedByMe: liked[r.ID],
			Reactions: reactions, MyReactions: my})
	}
	return out, nil
}

func (s *Service) comments(ctx context.Context, postID string) ([]models.CommunityComment, error) {
	type row struct {
		ID        string    `db:"id"`
		PostID    string    `db:"post_id"`
		AuthorID  string    `db:"author_id"`
		Content   string    `db:"content"`
		CreatedAt time.Time `db:"created_at"`
		UpdatedAt time.Time `db:"updated_at"`
		Nickname  string    `db:"nickname"`
		Avatar    *string   `db:"avatar"`
		Badge     *string   `db:"badge"`
	}
	var rows []row
	if err := s.db.SelectContext(ctx, &rows, `SELECT c.id, c.post_id, c.author_id, c.content, c.created_at, c.updated_at, COALESCE(NULLIF(trim(a.nickname), ''), 'anónimo') AS nickname,
		`+equipped("a.id", "avatar", "avatar")+`, `+equipped("a.id", "badge", "badge")+`
		FROM community_comments c JOIN users a ON a.id = c.author_id WHERE c.post_id::text = $1 ORDER BY c.created_at ASC`, postID); err != nil {
		return nil, err
	}
	out := make([]models.CommunityComment, 0, len(rows))
	for _, r := range rows {
		out = append(out, models.CommunityComment{ID: r.ID, PostID: r.PostID, AuthorID: r.AuthorID, Content: r.Content,
			CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt, Author: models.AuthorRef{ID: r.AuthorID, Nickname: r.Nickname, Avatar: r.Avatar, Badge: r.Badge}})
	}
	return out, nil
}

func (s *Service) Post(ctx context.Context, id, currentUser string, incViews bool) (*PostDetail, error) {
	if incViews {
		if _, err := s.db.ExecContext(ctx, `UPDATE community_posts SET views_count = views_count + 1 WHERE id::text = $1`, id); err != nil {
			return nil, err
		}
	}
	var row postRow
	err := s.db.GetContext(ctx, &row, `SELECT `+postCols+`
		FROM `+postFrom+` WHERE p.id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Post not found")
	}
	if err != nil {
		return nil, err
	}
	dec, err := s.decorate(ctx, []postRow{row}, currentUser)
	if err != nil {
		return nil, err
	}
	cs, err := s.comments(ctx, id)
	if err != nil {
		return nil, err
	}
	return &PostDetail{PostOut: dec[0], Comments: cs}, nil
}

var nonSlug = regexp.MustCompile(`[^a-z0-9\s-]`)
var spaces = regexp.MustCompile(`\s+`)
var dashes = regexp.MustCompile(`-+`)

func slugify(in string) string {
	t := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ := transform.String(t, strings.ToLower(in))
	s = nonSlug.ReplaceAllString(s, "")
	s = spaces.ReplaceAllString(strings.TrimSpace(s), "-")
	s = dashes.ReplaceAllString(s, "-")
	if len(s) > 50 {
		s = s[:50]
	}
	if s == "" {
		return "tag"
	}
	return s
}

func (s *Service) resolveTags(ctx context.Context, tx *sqlx.Tx, input []string) ([]string, error) {
	seen := map[string]bool{}
	type tg struct{ name, slug string }
	var list []tg
	for _, raw := range input {
		name := strings.TrimSpace(raw)
		if name == "" {
			continue
		}
		if len(name) > 40 {
			name = name[:40]
		}
		slug := slugify(raw)
		if seen[slug] {
			continue
		}
		seen[slug] = true
		list = append(list, tg{name, slug})
		if len(list) == 12 {
			break
		}
	}
	ids := make([]string, 0, len(list))
	for _, t := range list {
		var id string
		err := tx.GetContext(ctx, &id, `INSERT INTO community_tags (name, slug) VALUES ($1,$2)
			ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id`, t.name, t.slug)
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, nil
}

// CreatePost stores a post. Whoever calls it has already been authorised: through the API only an admin reaches
// it (see Handler.createPost) and the post is then OFFICIAL (a category is needed); older callers (tests,
// seeds) that send no category create a plain 'user' post.
func (s *Service) CreatePost(ctx context.Context, userID string, req CreatePostRequest) (*PostDetail, error) {
	kind := "user"
	if req.Category != "" {
		kind = "official"
	}
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	tagIDs, err := s.resolveTags(ctx, tx, req.Tags)
	if err != nil {
		return nil, err
	}
	content := strings.TrimSpace(req.Content)
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = deriveTitle(content)
	}
	var id string
	if err := tx.GetContext(ctx, &id, `INSERT INTO community_posts (author_id, title, content, kind, category) VALUES ($1,$2,$3,$4,NULLIF($5,'')) RETURNING id`,
		userID, title, content, kind, req.Category); err != nil {
		return nil, err
	}
	for _, tid := range tagIDs {
		if _, err := tx.ExecContext(ctx, `INSERT INTO community_post_tags (post_id, tag_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, id, tid); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.Post(ctx, id, userID, false)
}

// deriveTitle builds a 5–140 character title from the first non-empty line of a post's content.
func deriveTitle(content string) string {
	line := content
	if i := strings.IndexAny(line, "\r\n"); i >= 0 {
		line = line[:i]
	}
	r := []rune(strings.TrimSpace(line))
	if len(r) > 60 {
		r = append(r[:57], '.', '.', '.')
	}
	t := string(r)
	if len([]rune(t)) < 5 {
		t = "Publicación: " + t
	}
	return t
}

func derefS(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func (s *Service) postExists(ctx context.Context, id string) error {
	var ok bool
	if err := s.db.GetContext(ctx, &ok, `SELECT EXISTS(SELECT 1 FROM community_posts WHERE id::text = $1)`, id); err != nil {
		return err
	}
	if !ok {
		return httpx.NotFound("Post not found")
	}
	return nil
}

func (s *Service) AddComment(ctx context.Context, postID, userID string, req CreateCommentRequest) ([]models.CommunityComment, error) {
	if err := s.postExists(ctx, postID); err != nil {
		return nil, err
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO community_comments (post_id, author_id, content) VALUES ($1,$2,$3)`,
		postID, userID, strings.TrimSpace(req.Content)); err != nil {
		return nil, err
	}
	return s.comments(ctx, postID)
}

func (s *Service) Like(ctx context.Context, postID, userID string) error {
	if err := s.postExists(ctx, postID); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO community_likes (post_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, postID, userID)
	return err
}

func (s *Service) Unlike(ctx context.Context, postID, userID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM community_likes WHERE post_id::text = $1 AND user_id::text = $2`, postID, userID)
	return err
}

func (s *Service) Tags(ctx context.Context) ([]models.CommunityTag, error) {
	tags := []models.CommunityTag{}
	err := s.db.SelectContext(ctx, &tags, `SELECT * FROM community_tags ORDER BY name ASC`)
	return tags, err
}

// ----- HTTP -----

type Handler struct {
	svc  *Service
	auth func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth}
}

func (h *Handler) Routes(r chi.Router) {
	a := r.With(h.auth)
	a.Post("/posts", httpx.H(h.createPost))
	r.Get("/posts", httpx.H(h.listPosts(false)))
	a.Get("/posts/me", httpx.H(h.listPosts(true)))
	r.Get("/posts/{id}", httpx.H(h.getPost(false)))
	a.Get("/posts/{id}/me", httpx.H(h.getPost(true)))
	a.Post("/posts/{id}/comments", httpx.H(h.addComment))
	a.Post("/posts/{id}/like", httpx.H(h.like))
	a.Delete("/posts/{id}/like", httpx.H(h.unlike))
	r.Get("/tags", httpx.H(h.tags))
	a.Post("/posts/{id}/reactions/{kind}", httpx.H(h.react(true)))
	a.Delete("/posts/{id}/reactions/{kind}", httpx.H(h.react(false)))
	r.Get("/top-creators", httpx.H(h.topCreators))
	a.Get("/unread", httpx.H(h.unread))
	a.Post("/seen", httpx.H(h.markSeen))
	r.Get("/active-admins", httpx.H(h.activeAdmins))
	a.Post("/presence", httpx.H(h.presence))
	a.Post("/posts/{id}/image", httpx.H(h.uploadImage))
	r.Get("/posts/{id}/image", httpx.H(h.image))
}

// createPost godoc
//
//	@Summary	Crear una publicación oficial (solo admin; categoría obligatoria)
//	@Tags		Community
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		CreatePostRequest	true	"Publicación"
//	@Success	201		{object}	PostDetail
//	@Router		/forum/posts [post]
func (h *Handler) createPost(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	// Phase 15A: the Foro is an institutional channel. Only an admin publishes (official posts); a moderador or a
	// player reads, reacts and comments. The frontend hides the box too, this is the real barrier.
	if u.Role != models.RoleAdmin {
		return httpx.Forbidden("Solo los administradores pueden publicar en el Foro")
	}
	var req CreatePostRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	if req.Category == "" {
		return httpx.BadRequest("Elige una categoría para la publicación oficial")
	}
	p, err := h.svc.CreatePost(r.Context(), u.ID, req)
	if err != nil {
		return err
	}
	return httpx.Created(w, p)
}

func parseQuery(r *http.Request) (PostQuery, error) {
	q := PostQuery{Q: r.URL.Query().Get("q"), Tag: r.URL.Query().Get("tag"), Page: 1, Limit: 20, Sort: "recent"}
	var msgs []string
	if v := r.URL.Query().Get("page"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			msgs = append(msgs, "page must not be less than 1")
		} else {
			q.Page = n
		}
	}
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			msgs = append(msgs, "limit must be between 1 and 100")
		} else {
			q.Limit = n
		}
	}
	if v := r.URL.Query().Get("sort"); v != "" {
		if v != "recent" && v != "popular" {
			msgs = append(msgs, "sort must be one of the following values: recent, popular")
		} else {
			q.Sort = v
		}
	}
	if len(msgs) > 0 {
		return q, &httpx.Error{Status: 400, Message: msgs}
	}
	return q, nil
}

// listPosts godoc
//
//	@Summary	Listar publicaciones con filtros y paginación (público)
//	@Tags		Community
//	@Produce	json
//	@Param		q		query		string	false	"Texto a buscar"
//	@Param		tag		query		string	false	"Slug de etiqueta"
//	@Param		page	query		int		false	"Página"			default(1)
//	@Param		limit	query		int		false	"Tamaño de página"	default(20)
//	@Param		sort	query		string	false	"Orden"				Enums(recent, popular)	default(recent)
//	@Success	200		{object}	PostPage
//	@Router		/forum/posts [get]
//
// listPostsForUser godoc
//
//	@Summary	Listar publicaciones marcando los likes del usuario autenticado
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Param		q		query		string	false	"Texto a buscar"
//	@Param		tag		query		string	false	"Slug de etiqueta"
//	@Param		page	query		int		false	"Página"			default(1)
//	@Param		limit	query		int		false	"Tamaño de página"	default(20)
//	@Param		sort	query		string	false	"Orden"				Enums(recent, popular)	default(recent)
//	@Success	200		{object}	PostPage
//	@Router		/forum/posts/me [get]
func (h *Handler) listPosts(withUser bool) httpx.Handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		q, err := parseQuery(r)
		if err != nil {
			return err
		}
		uid := ""
		if withUser {
			u, err := httpx.MustUser(r)
			if err != nil {
				return err
			}
			uid = u.ID
		}
		page, err := h.svc.Posts(r.Context(), q, uid)
		if err != nil {
			return err
		}
		return httpx.OK(w, page)
	}
}

// getPost godoc
//
//	@Summary	Obtener una publicación por ID (público)
//	@Tags		Community
//	@Produce	json
//	@Param		id	path		string	true	"ID de la publicación"
//	@Success	200	{object}	PostDetail
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/forum/posts/{id} [get]
//
// getPostForUser godoc
//
//	@Summary	Obtener una publicación con el estado de like del usuario
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la publicación"
//	@Success	200	{object}	PostDetail
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/forum/posts/{id}/me [get]
func (h *Handler) getPost(withUser bool) httpx.Handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		uid := ""
		if withUser {
			u, err := httpx.MustUser(r)
			if err != nil {
				return err
			}
			uid = u.ID
		}
		p, err := h.svc.Post(r.Context(), chi.URLParam(r, "id"), uid, true)
		if err != nil {
			return err
		}
		return httpx.OK(w, p)
	}
}

// addComment godoc
//
//	@Summary	Comentar una publicación
//	@Tags		Community
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string					true	"ID de la publicación"
//	@Param		body	body		CreateCommentRequest	true	"Comentario"
//	@Success	201		{array}		models.CommunityComment
//	@Router		/forum/posts/{id}/comments [post]
func (h *Handler) addComment(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req CreateCommentRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	cs, err := h.svc.AddComment(r.Context(), chi.URLParam(r, "id"), u.ID, req)
	if err != nil {
		return err
	}
	return httpx.Created(w, cs)
}

// like godoc
//
//	@Summary	Dar like a una publicación
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la publicación"
//	@Success	201	{object}	map[string]bool
//	@Router		/forum/posts/{id}/like [post]
func (h *Handler) like(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.Like(r.Context(), chi.URLParam(r, "id"), u.ID); err != nil {
		return err
	}
	return httpx.Created(w, map[string]bool{"liked": true})
}

// unlike godoc
//
//	@Summary	Quitar el like de una publicación
//	@Tags		Community
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la publicación"
//	@Success	200	{object}	map[string]bool
//	@Router		/forum/posts/{id}/like [delete]
func (h *Handler) unlike(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.Unlike(r.Context(), chi.URLParam(r, "id"), u.ID); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"liked": false})
}

// tags godoc
//
//	@Summary	Listar etiquetas disponibles (público)
//	@Tags		Community
//	@Produce	json
//	@Success	200	{array}	models.CommunityTag
//	@Router		/forum/tags [get]
func (h *Handler) tags(w http.ResponseWriter, r *http.Request) error {
	t, err := h.svc.Tags(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}
