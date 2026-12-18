package admin

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
	"ctf-platform/backend/internal/vpn"
)

func TestJoinVPNSessionsAddsTheUserAndOrdersOldestFirst(t *testing.T) {
	conn := testutil.DB(t)
	s := &Service{db: conn}
	u1 := testutil.User(t, conn, "user", true, 0)
	u2 := testutil.User(t, conn, "user", true, 0)
	nick := "vpn_" + uuid.NewString()[:8]
	if _, err := conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, u1, nick); err != nil {
		t.Fatal(err)
	}
	ghost := uuid.NewString() // a tunnel whose user is gone must still be listed
	res, err := s.joinVPNSessions(context.Background(), true, []vpn.SessionDetail{
		{UserID: u2, Node: "n2", TunnelIP: "10.8.2.2", ConnectedSince: 200, BytesReceived: 5, BytesSent: 6},
		{UserID: u1, Node: "n1", TunnelIP: "10.8.1.2", ConnectedSince: 100},
		{UserID: ghost, Node: "n3", TunnelIP: "10.8.3.2", ConnectedSince: 300},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Available || res.Count != 3 || len(res.Sessions) != 3 {
		t.Fatalf("%+v", res)
	}
	if first := res.Sessions[0]; first.UserID != u1 || first.Nickname != nick || first.Email == "" || first.TunnelIP != "10.8.1.2" {
		t.Errorf("oldest first, with nickname and e-mail: %+v", first)
	}
	if mid := res.Sessions[1]; mid.UserID != u2 || mid.BytesReceived != 5 || mid.BytesSent != 6 {
		t.Errorf("counters must pass through: %+v", mid)
	}
	if last := res.Sessions[2]; last.UserID != ghost || last.Email != "" || last.Nickname != "" {
		t.Errorf("unknown user: listed with empty name: %+v", last)
	}
}

func TestJoinVPNSessionsWithNoTunnelsIsAnEmptyListNotNull(t *testing.T) {
	conn := testutil.DB(t)
	res, err := (&Service{db: conn}).joinVPNSessions(context.Background(), false, nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.Available || res.Count != 0 || res.Sessions == nil {
		t.Fatalf("%+v", res)
	}
}

// The route must sit behind the same staff guard as the rest of /admin: a plain user gets 403.
func TestVPNSessionsRouteIsBehindTheStaffGuard(t *testing.T) {
	h := &Handler{svc: &Service{}}
	r := chi.NewRouter()
	r.Route("/admin", func(ar chi.Router) {
		ar.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				u := httpx.User{ID: "u", Role: req.Header.Get("X-Role")}
				if u.Role != "admin" {
					http.Error(w, "forbidden", http.StatusForbidden)
					return
				}
				next.ServeHTTP(w, req.WithContext(httpx.WithUser(req.Context(), u)))
			})
		})
		h.Routes(ar)
	})
	for role, want := range map[string]int{"user": http.StatusForbidden, "admin": http.StatusOK} {
		req := httptest.NewRequest("GET", "/admin/vpn/sessions", nil)
		req.Header.Set("X-Role", role)
		rr := httptest.NewRecorder()
		r.ServeHTTP(rr, req)
		if rr.Code != want {
			t.Errorf("%s: %d, want %d: %s", role, rr.Code, want, rr.Body.String())
		}
	}
}
