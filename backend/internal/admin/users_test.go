package admin

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func TestAdminCannotSwitchOffTheirOwnAccount(t *testing.T) {
	conn := testutil.DB(t)
	s := &Service{db: conn}
	admin := testutil.User(t, conn, "admin", true, 0)
	_, err := s.ToggleUser(context.Background(), admin, admin)
	he, ok := err.(*httpx.Error)
	if !ok || he.Status != http.StatusBadRequest {
		t.Fatalf("want a 400, got %v", err)
	}
	var active bool
	if err := conn.Get(&active, `SELECT is_active FROM users WHERE id = $1`, admin); err != nil || !active {
		t.Fatalf("the account must stay active (%v, %v)", active, err)
	}
}

func TestSwitchingAnotherAccountOnWorksAndUsersListShowsTheNickname(t *testing.T) {
	conn := testutil.DB(t)
	s := &Service{db: conn}
	admin := testutil.User(t, conn, "admin", true, 0)
	nick := "ana_" + uuid.NewString()[:8]             // unique: the test database keeps its rows between runs
	other := testutil.User(t, conn, "user", false, 0) // inactive: switching it on needs no VPN revocation
	if _, err := conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, other, nick); err != nil {
		t.Fatal(err)
	}
	res, err := s.ToggleUser(context.Background(), admin, other)
	if err != nil || !res.IsActive {
		t.Fatalf("toggle: %+v %v", res, err)
	}
	users, err := s.Users(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, u := range users {
		if u.ID == other {
			found = u.Nickname == nick && u.IsActive
		}
	}
	if !found {
		t.Fatal("the users list must include the nickname and the new state")
	}
}

// RNF-10 criterion 2: enabling or disabling a user leaves an audit row with the author, the affected user and the date.
func TestTogglingAUserLeavesAnAuditRowWithAuthorAndTarget(t *testing.T) {
	conn := testutil.DB(t)
	s := &Service{db: conn}
	ctx := context.Background()
	admin := testutil.User(t, conn, "admin", true, 0)
	target := testutil.User(t, conn, "user", false, 0) // starts disabled: enabling it needs no VPN

	if _, err := s.ToggleUser(ctx, admin, target); err != nil {
		t.Fatal(err)
	}
	var action, meta string
	var created time.Time
	err := conn.QueryRow(`SELECT action, metadata::text, timestamp FROM audit_logs WHERE user_id = $1 AND action LIKE 'admin.user_%' ORDER BY timestamp DESC LIMIT 1`, admin).Scan(&action, &meta, &created)
	if err != nil {
		t.Fatalf("no audit row for the author: %v", err)
	}
	if action != "admin.user_enable" || !strings.Contains(meta, target) {
		t.Fatalf("row = %q %s, want admin.user_enable naming %s", action, meta, target)
	}
	if time.Since(created) > time.Minute {
		t.Fatalf("timestamp %v is not recent", created)
	}

	if _, err := s.ToggleUser(ctx, admin, target); err != nil {
		t.Fatal(err)
	}
	if n := count(t, s, `SELECT count(*) FROM audit_logs WHERE user_id = $1 AND action = 'admin.user_disable'`, admin); n != 1 {
		t.Fatalf("disable rows = %d, want 1", n)
	}
}

// RF-05 criterion 2 / audit V9: disabling a user also stops their running labs (and only theirs).
func TestDisablingAUserStopsTheirRunningLabsOnly(t *testing.T) {
	conn := testutil.DB(t)
	var mu sync.Mutex
	var destroyed []string
	done := make(chan struct{}, 4)
	s := &Service{db: conn, destroyLab: func(_ context.Context, id string) error {
		mu.Lock()
		destroyed = append(destroyed, id)
		mu.Unlock()
		done <- struct{}{}
		return nil
	}}
	admin := testutil.User(t, conn, "admin", true, 0)
	victim := testutil.User(t, conn, "user", true, 0)
	other := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "easy", 30)
	add := func(user, status string) string {
		var id string
		if err := conn.Get(&id, `INSERT INTO lab_instances (user_id, template_id, status, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour') RETURNING id`, user, tpl, status); err != nil {
			t.Fatal(err)
		}
		return id
	}
	run1, run2 := add(victim, "running"), add(victim, "running")
	add(victim, "stopped")
	otherRun := add(other, "running")

	if _, err := s.ToggleUser(context.Background(), admin, victim); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatalf("only %d of 2 labs were stopped", i)
		}
	}
	time.Sleep(200 * time.Millisecond) // nothing else may follow
	mu.Lock()
	defer mu.Unlock()
	got := strings.Join(destroyed, ",")
	if len(destroyed) != 2 || !strings.Contains(got, run1) || !strings.Contains(got, run2) || strings.Contains(got, otherRun) {
		t.Fatalf("destroyed = %v, want exactly %s and %s (not %s)", destroyed, run1, run2, otherRun)
	}
}
