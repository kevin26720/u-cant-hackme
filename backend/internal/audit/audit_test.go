package audit

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

// router builds a mini API: `auth` plays the authentication middleware (it reports who the caller is).
func router(conn *sqlx.DB, who httpx.User) http.Handler {
	r := chi.NewRouter()
	r.Route("/api", func(api chi.Router) {
		api.Use(Middleware(conn))
		authed := func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, rq *http.Request) {
				if who.ID != "" {
					httpx.ReportActor(rq.Context(), who)
				}
				next.ServeHTTP(w, rq)
			})
		}
		ok := func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) }
		api.With(authed).Post("/flags/submit", ok)
		api.With(authed).Get("/community/posts/me", ok)
		api.With(authed).Post("/community/posts/{id}/like", ok)
		api.With(authed).Put("/cosmetics/me/equipped", ok)
		api.With(authed).Post("/community/presence", ok)
		api.With(authed).Post("/auth/unknown-thing", ok)
		api.With(authed).Delete("/admin/instances/{id}", func(w http.ResponseWriter, _ *http.Request) {
			httpx.WriteError(w, httpx.Forbidden("Forbidden resource"))
		})
		api.Post("/auth/login", ok) // no authentication: nobody to attribute it to
	})
	return r
}

func do(h http.Handler, method, path, body string) {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	h.ServeHTTP(httptest.NewRecorder(), req)
}

type row struct {
	Action    string  `db:"action"`
	Module    *string `db:"module"`
	ActorRole *string `db:"actor_role"`
	Status    *int    `db:"status"`
	Meta      string  `db:"meta"`
}

func rows(t *testing.T, conn *sqlx.DB, user string) []row {
	t.Helper()
	var out []row
	if err := conn.Select(&out, `SELECT action, module, actor_role, status, metadata::text AS meta FROM audit_logs WHERE user_id = $1 ORDER BY timestamp, id`, user); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestWritesAreRecordedWithModuleRoleAndStatus(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	h := router(conn, httpx.User{ID: user, Email: "x@y.z", Role: "user"})

	do(h, "POST", "/api/flags/submit", `{"templateId":"11111111-1111-1111-1111-111111111111","flag":"CTF{very_secret}"}`)
	do(h, "POST", "/api/community/posts/abc/like", "")
	do(h, "PUT", "/api/cosmetics/me/equipped", `{"category":"badge","id":"bd-1","extra":"no"}`)
	do(h, "GET", "/api/community/posts/me", "")  // reads are not recorded
	do(h, "POST", "/api/community/presence", "") // keep-alives are not recorded
	do(h, "POST", "/api/auth/unknown-thing", "") // unlisted route: still recorded, by first segment

	got := rows(t, conn, user)
	if len(got) != 4 {
		t.Fatalf("want 4 rows (flag, like, equip, fallback), got %d: %+v", len(got), got)
	}
	want := []struct{ action, module string }{
		{"retos.flag_submit", ModRetos}, {"comunidad.like", ModComunidad}, {"recompensas.equip", ModRecompensas}, {"ajustes.post", ModAjustes},
	}
	for i, w := range want {
		if got[i].Action != w.action || got[i].Module == nil || *got[i].Module != w.module {
			t.Fatalf("row %d: %+v, want %+v", i, got[i], w)
		}
		if got[i].ActorRole == nil || *got[i].ActorRole != "user" || got[i].Status == nil || *got[i].Status != 200 {
			t.Fatalf("row %d role/status: %+v", i, got[i])
		}
	}
	if strings.Contains(got[0].Meta, "CTF{") || strings.Contains(got[0].Meta, "very_secret") || strings.Contains(got[0].Meta, "\"flag\"") {
		t.Fatalf("the submitted flag must never be stored: %s", got[0].Meta)
	}
	if !strings.Contains(got[0].Meta, "11111111-1111-1111-1111-111111111111") {
		t.Fatalf("the challenge id should be kept: %s", got[0].Meta)
	}
	if !strings.Contains(got[1].Meta, `"id": "abc"`) {
		t.Fatalf("route params should be kept: %s", got[1].Meta)
	}
	if !strings.Contains(got[2].Meta, "bd-1") || strings.Contains(got[2].Meta, "extra") {
		t.Fatalf("only the allow-listed fields are stored: %s", got[2].Meta)
	}
}

func TestAdminActionsCarryTheAdminRoleAndDeniedAttemptsAreKept(t *testing.T) {
	conn := testutil.DB(t)
	admin := testutil.User(t, conn, "admin", true, 0)
	do(router(conn, httpx.User{ID: admin, Role: "admin"}), "DELETE", "/api/admin/instances/i1", "")
	got := rows(t, conn, admin)
	if len(got) != 1 || got[0].Action != "admin.instance_destroy" || *got[0].ActorRole != "admin" || *got[0].Module != ModAdmin {
		t.Fatalf("admin row: %+v", got)
	}
	if *got[0].Status != 403 {
		t.Fatalf("a refused request keeps its status, got %d", *got[0].Status)
	}
}

func TestUnauthenticatedRequestsAreNotAttributed(t *testing.T) {
	conn := testutil.DB(t)
	var before int
	conn.Get(&before, `SELECT count(*) FROM audit_logs`)
	do(router(conn, httpx.User{}), "POST", "/api/auth/login", `{"identifier":"a","password":"secret"}`)
	var after int
	conn.Get(&after, `SELECT count(*) FROM audit_logs`)
	if after != before {
		t.Fatalf("an unauthenticated request must not create rows (%d -> %d)", before, after)
	}
}
