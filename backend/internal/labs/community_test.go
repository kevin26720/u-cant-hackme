package labs

import (
	"context"
	"net/http"
	"testing"

	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// communityTemplate makes a hard (not a starter) review-uploaded template by authorID.
func communityTemplate(t *testing.T, s *Service, authorID string) string {
	t.Helper()
	tpl := testutil.Template(t, s.db, "hard", 15)
	if _, err := s.db.Exec(`UPDATE lab_templates SET generated_by = 'review', author_id = $2 WHERE id = $1`, tpl, authorID); err != nil {
		t.Fatal(err)
	}
	return tpl
}

func TestCommunityTemplateShowsNicknameNeverEmail(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	named := testutil.User(t, s.db, "user", true, 0)
	nick := "nick" + named[:6]
	if _, err := s.db.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, named, nick); err != nil {
		t.Fatal(err)
	}
	anon := testutil.User(t, s.db, "user", true, 0)
	a, b := communityTemplate(t, s, named), communityTemplate(t, s, anon)

	list, err := s.CommunityTemplates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, l := range list {
		if l.Author != nil { // the shared test database may hold older uploads without an author
			got[l.ID] = *l.Author
		}
	}
	if got[a] != nick || got[b] != AnonymousAuthor {
		t.Fatalf("authors: %q (want %q), %q (want %q)", got[a], nick, got[b], AnonymousAuthor)
	}
	// Platform templates carry no author; disabled community templates are not listed.
	if _, err := s.db.Exec(`UPDATE lab_templates SET is_active = false WHERE id = $1`, b); err != nil {
		t.Fatal(err)
	}
	list, _ = s.CommunityTemplates(ctx)
	for _, l := range list {
		if l.ID == b {
			t.Fatal("disabled community template listed")
		}
		if l.GeneratedBy != "review" {
			t.Fatalf("platform template %s in the community list", l.ID)
		}
	}
}

func TestCommunityTemplateUnlockedForEveryone(t *testing.T) {
	s := newSvc(t)
	author := testutil.User(t, s.db, "user", true, 0)
	hard := communityTemplate(t, s, author)
	easy := communityTemplate(t, s, author)
	if _, err := s.db.Exec(`UPDATE lab_templates SET difficulty = 'easy' WHERE id = $1`, easy); err != nil {
		t.Fatal(err)
	}
	player := testutil.User(t, s.db, "user", true, 0)
	list, err := s.TemplatesWithUnlocks(context.Background(), player, models.RoleUser)
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, l := range list {
		if l.ID == hard || l.ID == easy {
			seen++
			// "community" wins over "starter" (the plan's order: box, community, starter).
			if !l.Unlocked || l.UnlockSource != "community" {
				t.Errorf("community template (%s): unlocked=%v source=%q", l.Difficulty, l.Unlocked, l.UnlockSource)
			}
		}
	}
	if seen != 2 {
		t.Fatalf("community templates listed: %d of 2", seen)
	}
}

func TestAuthorCannotScoreOwnChallenge(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	author := testutil.User(t, s.db, "user", true, 0)
	tpl := communityTemplate(t, s, author)
	if _, err := s.db.Exec(`INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, $2, 100)`, tpl, flags.Hash("CTF{own_lab}")); err != nil {
		t.Fatal(err)
	}
	fs := flags.NewService(s.db, nil)
	_, err := fs.Submit(ctx, author, "user", flags.SubmitRequest{TemplateID: tpl, Flag: "CTF{own_lab}"})
	wantStatus(t, err, http.StatusForbidden, "author submits the flag of their own challenge")
	var n int
	if err := s.db.Get(&n, `SELECT count(*) FROM user_flags WHERE user_id = $1`, author); err != nil || n != 0 {
		t.Fatalf("author credited: %d %v", n, err)
	}
}
