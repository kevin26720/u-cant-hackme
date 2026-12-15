package community

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"ctf-platform/backend/internal/testutil"
)

// F6 (Phase 8E): the public feed shows the author's nickname ("anónimo" without one), never the email.
func TestFeedShowsNicknameNeverEmail(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	named := testutil.User(t, conn, "user", true, 0)
	nick := "feed" + named[:6]
	if _, err := conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, named, nick); err != nil {
		t.Fatal(err)
	}
	anon := testutil.User(t, conn, "user", true, 0)
	var email string
	if err := conn.Get(&email, `SELECT email FROM users WHERE id = $1`, named); err != nil {
		t.Fatal(err)
	}

	title := "Publicación de prueba " + named[:8]
	post, err := s.CreatePost(ctx, named, CreatePostRequest{Title: title, Content: "contenido de la publicación"})
	if err != nil {
		t.Fatal(err)
	}
	comments, err := s.AddComment(ctx, post.ID, anon, CreateCommentRequest{Content: "un comentario"})
	if err != nil {
		t.Fatal(err)
	}
	detail, err := s.Post(ctx, post.ID, "", false)
	if err != nil {
		t.Fatal(err)
	}
	page, err := s.Posts(ctx, PostQuery{Q: title, Page: 1, Limit: 10}, "")
	if err != nil {
		t.Fatal(err)
	}
	if detail.Author.Nickname != nick || len(comments) != 1 || comments[0].Author.Nickname != "anónimo" {
		t.Fatalf("authors: post %q (want %q), comment %+v", detail.Author.Nickname, nick, comments)
	}
	for name, v := range map[string]any{"detail": detail, "page": page} {
		raw, _ := json.Marshal(v)
		if strings.Contains(string(raw), "email") || strings.Contains(string(raw), email) {
			t.Errorf("%s exposes an email: %s", name, raw)
		}
	}
	if len(page.Items) != 1 || page.Items[0].Author.Nickname != nick {
		t.Fatalf("list: %+v", page.Items)
	}
}

func TestTopCreatorsActiveAdminsAndImages(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	a := testutil.User(t, conn, "user", true, 0)
	b := testutil.User(t, conn, "user", true, 0)
	adm := testutil.User(t, conn, "admin", true, 0)
	for _, id := range []string{a, b, adm} {
		if _, err := conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, id, "t"+id[:8]); err != nil {
			t.Fatal(err)
		}
	}
	// a publishes 2 posts (no title: derived), b publishes 1.
	p1, err := s.CreatePost(ctx, a, CreatePostRequest{Content: "primera publicación de a"})
	if err != nil || p1.Title == "" {
		t.Fatalf("derived title: %v %q", err, p1.Title)
	}
	if _, err := s.CreatePost(ctx, a, CreatePostRequest{Content: "segunda publicación de a"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreatePost(ctx, b, CreatePostRequest{Content: "publicación de b"}); err != nil {
		t.Fatal(err)
	}
	// "Usuarios destacados" (Phase 15A) = most uploaded challenges: a uploads 2, b uploads 1, a deleted one does not count.
	for _, x := range []struct {
		author string
		n      int
	}{{a, 2}, {b, 1}} {
		for k := 0; k < x.n; k++ {
			tpl := testutil.Template(t, conn, "easy", 30)
			conn.Exec(`UPDATE lab_templates SET generated_by = 'review', author_id = $2 WHERE id = $1`, tpl, x.author)
		}
	}
	gone := testutil.Template(t, conn, "easy", 30)
	conn.Exec(`UPDATE lab_templates SET generated_by = 'review', author_id = $2, deleted_at = now() WHERE id = $1`, gone, b)
	top, err := s.TopCreators(ctx, 100000)
	if err != nil {
		t.Fatal(err)
	}
	pos := map[string]int{}
	for i, r := range top {
		pos[r.ID] = i
		if r.ID == a && r.ChallengesCount != 2 || r.ID == b && r.ChallengesCount != 1 {
			t.Fatalf("challenge counts wrong: %+v", r)
		}
	}
	if _, ok := pos[b]; !ok || pos[a] > pos[b] {
		t.Fatal("the creator with more challenges must come first")
	}
	if _, ok := pos[adm]; ok {
		t.Fatal("somebody with no uploaded challenge is not listed")
	}

	// Equipped badge shows on the post author.
	if _, err := conn.Exec(`INSERT INTO user_equipped_cosmetics (user_id, category, cosmetic_id) VALUES ($1,'badge','bd-1')`, a); err != nil {
		t.Fatal(err)
	}
	d, err := s.Post(ctx, p1.ID, "", false)
	if err != nil || d.Author.Badge == nil || *d.Author.Badge != "bd-1" || d.Author.Avatar != nil {
		t.Fatalf("author cosmetics: %v %+v", err, d.Author)
	}

	// Active admins need a recent heartbeat.
	has := func() bool {
		list, err := s.ActiveAdmins(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range list {
			if r.ID == adm {
				return true
			}
		}
		return false
	}
	if has() {
		t.Fatal("an admin never seen must not be active")
	}
	if err := s.Touch(ctx, adm); err != nil || !has() {
		t.Fatalf("a just-seen admin must be active (%v)", err)
	}
	if _, err := conn.Exec(`UPDATE user_presence SET last_seen_at = now() - interval '1 hour' WHERE user_id = $1`, adm); err != nil {
		t.Fatal(err)
	}
	if has() {
		t.Fatal("an admin seen an hour ago must not be active")
	}
	if err := s.Touch(ctx, a); err != nil {
		t.Fatal(err)
	}
	if list, _ := s.ActiveAdmins(ctx); func() bool {
		for _, r := range list {
			if r.ID == a {
				return true
			}
		}
		return false
	}() {
		t.Fatal("a regular user must never be listed as an admin")
	}

	// Images: type decided by content, size limit, only the author.
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00")
	if err := s.SetImage(ctx, p1.ID, b, png); err == nil {
		t.Fatal("only the author may upload")
	}
	if err := s.SetImage(ctx, p1.ID, a, []byte("<html>no soy una imagen</html>")); err == nil {
		t.Fatal("a non-image must be rejected")
	}
	if err := s.SetImage(ctx, p1.ID, a, append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, MaxImageBytes)...)); err == nil {
		t.Fatal("an oversized image must be rejected")
	}
	if err := s.SetImage(ctx, p1.ID, a, png); err != nil {
		t.Fatal(err)
	}
	mime, data, err := s.Image(ctx, p1.ID)
	if err != nil || mime != "image/png" || len(data) != len(png) {
		t.Fatalf("image: %v %s %d", err, mime, len(data))
	}
	d, _ = s.Post(ctx, p1.ID, "", false)
	if !d.HasImage {
		t.Fatal("post should report hasImage")
	}
}

func TestExtraReactionsAreCountedPerUser(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	a := testutil.User(t, conn, "user", true, 0)
	b := testutil.User(t, conn, "user", true, 0)
	p, err := s.CreatePost(ctx, a, CreatePostRequest{Content: "una publicación para reaccionar"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.React(ctx, p.ID, "", "angry", true); err == nil {
		t.Fatal("an unknown reaction must be rejected")
	}
	for _, u := range []string{a, b} {
		if err := s.React(ctx, p.ID, u, "laugh", true); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.React(ctx, p.ID, a, "laugh", true); err != nil { // idempotent
		t.Fatal(err)
	}
	d, _ := s.Post(ctx, p.ID, a, false)
	if d.Reactions["laugh"] != 2 || d.Reactions["meh"] != 0 || len(d.MyReactions) != 1 || d.MyReactions[0] != "laugh" {
		t.Fatalf("reactions: %+v mine=%v", d.Reactions, d.MyReactions)
	}
	if err := s.React(ctx, p.ID, a, "laugh", false); err != nil {
		t.Fatal(err)
	}
	d, _ = s.Post(ctx, p.ID, a, false)
	if d.Reactions["laugh"] != 1 || len(d.MyReactions) != 0 {
		t.Fatalf("after removing: %+v mine=%v", d.Reactions, d.MyReactions)
	}
}
