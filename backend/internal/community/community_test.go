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
