package admin

import (
	"context"
	"net/http"
	"sync"
	"testing"

	"github.com/google/uuid"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

type fakeIdentity struct {
	mu      sync.Mutex
	deleted []string
}

func (f *fakeIdentity) DeleteUser(_ context.Context, id string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.deleted = append(f.deleted, id)
	return nil
}

func count(t *testing.T, s *Service, q string, args ...any) int {
	t.Helper()
	var n int
	if err := s.db.Get(&n, q, args...); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestDeletingAUserRemovesTheirActivityAndLeavesAnAuditRow(t *testing.T) {
	conn := testutil.DB(t)
	ident := &fakeIdentity{}
	s := &Service{db: conn, ident: ident}
	ctx := context.Background()
	admin := testutil.User(t, conn, "admin", true, 0)
	victim := testutil.User(t, conn, "user", true, 0)
	var logtoID string
	conn.Get(&logtoID, `SELECT logto_id FROM users WHERE id = $1`, victim)
	nick := "gone_" + uuid.NewString()[:8]
	conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, victim, nick)

	// What the victim did: a solved flag, a finished lab, a post, a ticket, an audit trail, a linked provider.
	tpl := testutil.Template(t, conn, "easy", 30)
	var flagID string
	conn.Get(&flagID, `INSERT INTO flags (template_id, flag_hash) VALUES ($1, 'x') RETURNING id`, tpl)
	conn.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, victim, flagID)
	conn.Exec(`INSERT INTO lab_instances (user_id, template_id, status) VALUES ($1, $2, 'stopped')`, victim, tpl)
	conn.Exec(`INSERT INTO community_posts (author_id, title, content) VALUES ($1, 't', 'c')`, victim)
	conn.Exec(`INSERT INTO tickets (user_id, module, category, subject, description) VALUES ($1, 'retos', 'bug', 's', 'd')`, victim)
	conn.Exec(`INSERT INTO audit_logs (user_id, action) VALUES ($1, 'retos.start')`, victim)
	conn.Exec(`INSERT INTO koth_scores (arena_id, user_id, total_points) VALUES ('a1', $1, 5)`, victim)
	conn.Exec(`INSERT INTO user_identities (provider, provider_user_id, logto_id) VALUES ('github', $1, $2)`, "p-"+uuid.NewString()[:8], logtoID)
	conn.Exec(`INSERT INTO account_security (logto_id, recovery_hash) VALUES ($1, 'h')`, logtoID)

	res, err := s.DeleteUser(ctx, admin, victim)
	if err != nil || res.ID != victim {
		t.Fatalf("delete: %+v %v", res, err)
	}
	for table, col := range map[string]string{
		"users": "id", "user_flags": "user_id", "lab_instances": "user_id", "community_posts": "author_id", "tickets": "user_id",
	} {
		if n := count(t, s, `SELECT count(*) FROM `+table+` WHERE `+col+` = $1`, victim); n != 0 {
			t.Errorf("%s still has %d rows of the deleted user", table, n)
		}
	}
	if n := count(t, s, `SELECT count(*) FROM koth_scores WHERE user_id = $1`, victim); n != 0 {
		t.Error("koth_scores kept the user's rows")
	}
	if n := count(t, s, `SELECT count(*) FROM user_identities WHERE logto_id = $1`, logtoID) +
		count(t, s, `SELECT count(*) FROM account_security WHERE logto_id = $1`, logtoID); n != 0 {
		t.Error("provider links / recovery code must go too")
	}
	if len(ident.deleted) != 1 || ident.deleted[0] != logtoID {
		t.Errorf("the Logto identity must be deleted: %v", ident.deleted)
	}
	// The trail survives, anonymised, and records who deleted whom.
	if n := count(t, s, `SELECT count(*) FROM audit_logs WHERE action = 'retos.start' AND user_id IS NULL`); n < 1 {
		t.Error("the user's old audit rows must stay (with the user emptied)")
	}
	if n := count(t, s, `SELECT count(*) FROM audit_logs WHERE action = 'admin.user_delete' AND user_id = $1 AND actor_role = 'admin' AND module = 'admin'
		AND metadata->>'deleted_id' = $2 AND metadata->>'deleted_nickname' = $3`, admin, victim, nick); n != 1 {
		t.Errorf("exactly one admin.user_delete row naming the victim expected, got %d", n)
	}
	if _, err := s.DeleteUser(ctx, admin, victim); err == nil || err.(*httpx.Error).Status != http.StatusNotFound {
		t.Errorf("deleting twice: want 404, got %v", err)
	}
}

func TestNobodyDeletesThemselvesOrAnAdministrator(t *testing.T) {
	conn := testutil.DB(t)
	s := &Service{db: conn, ident: &fakeIdentity{}}
	admin := testutil.User(t, conn, "admin", true, 0)
	other := testutil.User(t, conn, "admin", true, 0)
	if _, err := s.DeleteUser(context.Background(), admin, admin); err == nil || err.(*httpx.Error).Status != http.StatusBadRequest {
		t.Errorf("own account: want 400, got %v", err)
	}
	if _, err := s.DeleteUser(context.Background(), admin, other); err == nil || err.(*httpx.Error).Status != http.StatusForbidden {
		t.Errorf("another administrator: want 403, got %v", err)
	}
	if n := count(t, s, `SELECT count(*) FROM users WHERE id IN ($1, $2)`, admin, other); n != 2 {
		t.Error("both administrators must still exist")
	}
}

// Phase 13C: a moderador account is staff too, so it is not deletable from the panel either.
func TestAModeradorAccountIsNotDeletable(t *testing.T) {
	conn := testutil.DB(t)
	s := &Service{db: conn, ident: &fakeIdentity{}}
	actor := testutil.User(t, conn, "moderador", true, 0)
	mod := testutil.User(t, conn, "moderador", true, 0)
	if _, err := s.DeleteUser(context.Background(), actor, mod); err == nil || err.(*httpx.Error).Status != http.StatusForbidden {
		t.Errorf("moderador target: want 403, got %v", err)
	}
}
