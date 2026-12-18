package community

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

// router mounts the Foro routes with a stand-in for the authentication middleware: X-Test-User / X-Test-Role.
func router(t *testing.T) (http.Handler, *Service) {
	conn := testutil.DB(t)
	s := NewService(conn)
	h := NewHandler(s, func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if id := r.Header.Get("X-Test-User"); id != "" {
				r = r.WithContext(httpx.WithUser(r.Context(), httpx.User{ID: id, Role: r.Header.Get("X-Test-Role")}))
				next.ServeHTTP(w, r)
				return
			}
			httpx.WriteError(w, httpx.Unauthorized("Unauthorized"))
		})
	})
	r := chi.NewRouter()
	r.Route("/forum", h.Routes)
	return r, s
}

func do(h http.Handler, method, path, user, role, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if user != "" {
		req.Header.Set("X-Test-User", user)
		req.Header.Set("X-Test-Role", role)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

const official = `{"content":"Mantenimiento programado esta noche.","category":"news"}`

func TestOnlyAdminsPublishOfficialPosts(t *testing.T) {
	h, s := router(t)
	conn := testutil.DB(t)
	admin := testutil.User(t, conn, "admin", true, 0)
	mod := testutil.User(t, conn, "moderador", true, 0)
	user := testutil.User(t, conn, "user", true, 0)

	for who, role := range map[string]string{mod: "moderador", user: "user"} {
		if rec := do(h, "POST", "/forum/posts", who, role, official); rec.Code != 403 {
			t.Errorf("%s must not publish: want 403, got %d", role, rec.Code)
		}
	}
	if rec := do(h, "POST", "/forum/posts", "", "", official); rec.Code != 401 {
		t.Errorf("no session: want 401, got %d", rec.Code)
	}
	if rec := do(h, "POST", "/forum/posts", admin, "admin", `{"content":"Sin categoría, no vale."}`); rec.Code != 400 {
		t.Errorf("no category: want 400, got %d", rec.Code)
	}
	if rec := do(h, "POST", "/forum/posts", admin, "admin", `{"content":"Categoría inventada.","category":"hax"}`); rec.Code != 400 {
		t.Errorf("bad category: want 400, got %d", rec.Code)
	}
	rec := do(h, "POST", "/forum/posts", admin, "admin", official)
	if rec.Code != 201 || !strings.Contains(rec.Body.String(), `"kind":"official"`) || !strings.Contains(rec.Body.String(), `"category":"news"`) {
		t.Fatalf("admin: %d %s", rec.Code, rec.Body)
	}
	// The new limit: 5000 characters pass, 5001 do not.
	if rec := do(h, "POST", "/forum/posts", admin, "admin", `{"content":"`+strings.Repeat("a", MaxContentChars)+`","category":"update"}`); rec.Code != 201 {
		t.Errorf("5000 chars: want 201, got %d", rec.Code)
	}
	if rec := do(h, "POST", "/forum/posts", admin, "admin", `{"content":"`+strings.Repeat("a", MaxContentChars+1)+`","category":"update"}`); rec.Code != 400 {
		t.Errorf("5001 chars: want 400, got %d", rec.Code)
	}
	// Reactions and comments stay open to everybody signed in.
	var id string
	conn.Get(&id, `SELECT id FROM community_posts WHERE kind = 'official' ORDER BY created_at DESC LIMIT 1`)
	if rec := do(h, "POST", "/forum/posts/"+id+"/like", user, "user", ""); rec.Code != 200 && rec.Code != 201 {
		t.Errorf("a player reacts: %d", rec.Code)
	}
	_ = s
}

func TestAnAutomaticPostAnnouncesTheChallengeWithItsCreator(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	creator := testutil.User(t, conn, "user", true, 0)
	conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, creator, "cr"+creator[:8])
	tpl := testutil.Template(t, conn, "medium", 45)
	official := testutil.Template(t, conn, "easy", 30) // not uploaded through the review: no announcement
	conn.Exec(`UPDATE lab_templates SET generated_by = 'review', author_id = $2, name = 'Reto de prueba ' || $3 WHERE id = $1`, tpl, creator, creator[:8])

	if err := s.AnnounceChallenge(ctx, official); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ { // idempotent
		if err := s.AnnounceChallenge(ctx, tpl); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	conn.Get(&n, `SELECT count(*) FROM community_posts WHERE template_id IN ($1, $2)`, tpl, official)
	if n != 1 {
		t.Fatalf("one automatic post for the uploaded challenge and none for the official one, got %d", n)
	}
	page, err := s.Posts(ctx, PostQuery{Q: "Reto de prueba " + creator[:8], Page: 1, Limit: 10}, "")
	if err != nil || len(page.Items) != 1 {
		t.Fatalf("feed: %v %+v", err, page)
	}
	p := page.Items[0]
	if p.Kind != "auto_challenge" || p.Author.Nickname != "cr"+creator[:8] || p.Challenge == nil || p.Challenge.ID != tpl || !p.Challenge.Available || p.Challenge.Difficulty != "medium" {
		t.Fatalf("automatic post: %+v challenge=%+v", p.CommunityPost, p.Challenge)
	}
	// A disabled challenge keeps the post but not the link.
	conn.Exec(`UPDATE lab_templates SET admin_disabled = true WHERE id = $1`, tpl)
	d, _ := s.Post(ctx, p.ID, "", false)
	if d.Challenge == nil || d.Challenge.Available {
		t.Fatalf("a disabled challenge must not be offered: %+v", d.Challenge)
	}
	// Reactions work on it like on any post.
	if err := s.Like(ctx, p.ID, creator); err != nil {
		t.Fatal(err)
	}
}

func TestUnreadLightsTheBadgeUntilTheForumIsOpened(t *testing.T) {
	h, s := router(t)
	conn := testutil.DB(t)
	ctx := context.Background()
	reader := testutil.User(t, conn, "user", true, 0)
	admin := testutil.User(t, conn, "admin", true, 0)
	creator := testutil.User(t, conn, "user", true, 0)

	unread := func(who string) bool {
		rec := do(h, "GET", "/forum/unread", who, "user", "")
		return rec.Code == 200 && strings.Contains(rec.Body.String(), `"unread":true`)
	}
	if unread(reader) {
		t.Fatal("a fresh account has nothing pending")
	}
	// Plain user posts never light it; an official post does, for everyone but its author.
	s.CreatePost(ctx, creator, CreatePostRequest{Content: "una publicación libre de siempre"})
	if unread(reader) {
		t.Fatal("a plain post must not light the badge")
	}
	if _, err := s.CreatePost(ctx, admin, CreatePostRequest{Content: "Anuncio oficial de prueba", Category: "event"}); err != nil {
		t.Fatal(err)
	}
	if !unread(reader) {
		t.Fatal("an official post must light the badge")
	}
	if unread(admin) {
		t.Fatal("the author does not get a badge for their own post")
	}
	if rec := do(h, "POST", "/forum/seen", reader, "user", ""); rec.Code != 200 {
		t.Fatalf("seen: %d", rec.Code)
	}
	if unread(reader) {
		t.Fatal("opening the Foro clears the badge")
	}
	// An automatic post after that lights it again.
	tpl := testutil.Template(t, conn, "easy", 30)
	conn.Exec(`UPDATE lab_templates SET generated_by = 'review', author_id = $2 WHERE id = $1`, tpl, creator)
	conn.Exec(`UPDATE user_forum_seen SET seen_at = now() - interval '1 minute' WHERE user_id = $1`, reader)
	if err := s.AnnounceChallenge(ctx, tpl); err != nil {
		t.Fatal(err)
	}
	if !unread(reader) {
		t.Fatal("an automatic post must light the badge")
	}
	if rec := do(h, "GET", "/forum/unread", "", "", ""); rec.Code != 401 {
		t.Errorf("no session: want 401, got %d", rec.Code)
	}
}
