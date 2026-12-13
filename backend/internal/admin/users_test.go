package admin

import (
	"context"
	"net/http"
	"testing"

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
