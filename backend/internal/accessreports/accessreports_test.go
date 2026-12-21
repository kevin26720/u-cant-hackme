package accessreports

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"ctf-platform/backend/internal/auth"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

// router mounts the public form and the admin routes the way main.go does: the admin ones behind the
// admin role. `as` decides who the request is (a stand-in for the authentication middleware).
func router(t *testing.T) (http.Handler, *Handler) {
	conn := testutil.DB(t)
	h := NewHandler(NewService(conn))
	r := chi.NewRouter()
	r.Route("/auth", h.PublicRoutes)
	r.Route("/admin/access-reports", func(ar chi.Router) {
		ar.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				switch req.Header.Get("X-Test-Role") {
				case "":
				default:
					id := testutil.User(t, conn, req.Header.Get("X-Test-Role"), true, 0)
					req = req.WithContext(httpx.WithUser(req.Context(), httpx.User{ID: id, Role: req.Header.Get("X-Test-Role")}))
				}
				next.ServeHTTP(w, req)
			})
		})
		ar.Use(auth.Role("moderador", "admin")) // staff guard of the /admin group
		ar.Use(auth.Role("admin"))              // stricter guard of the reports
		h.AdminRoutes(ar)
	})
	return r, h
}

func call(h http.Handler, method, path, role, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "10.1.2.3:99"
	if role != "" {
		req.Header.Set("X-Test-Role", role)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func body(affected, contactMail, phone string) string {
	return fmt.Sprintf(`{"kind":"linked_account_email","affected_email":%q,"provider":"google","description":"No cree yo esa cuenta, necesito ayuda.","contact_email":%q,"contact_phone":%q}`,
		affected, contactMail, phone)
}

func TestCreateValidatesAndStoresTheReport(t *testing.T) {
	r, _ := router(t)
	affected := "afectado-" + uuid.NewString()[:8] + "@test.io"

	for name, b := range map[string]string{
		"no contact":       body(affected, "", ""),
		"bad phone":        body(affected, "", "abc"),
		"bad contact":      body(affected, "no-es-correo", ""),
		"short text":       strings.Replace(body(affected, "a@b.io", ""), "No cree yo esa cuenta, necesito ayuda.", "hola", 1),
		"unknown kind":     strings.Replace(body(affected, "a@b.io", ""), "linked_account_email", "hack", 1),
		"unknown provider": strings.Replace(body(affected, "a@b.io", ""), `"google"`, `"facebook"`, 1),
	} {
		if rec := call(r, "POST", "/auth/access-reports", "", b); rec.Code != 400 {
			t.Errorf("%s: want 400, got %d %s", name, rec.Code, rec.Body)
		}
	}
	// No session needed; a phone alone is enough.
	if rec := call(r, "POST", "/auth/access-reports", "", body(affected, "", "+593 99 123 4567")); rec.Code != 201 {
		t.Fatalf("valid report: %d %s", rec.Code, rec.Body)
	}
}

// The "Contáctanos" form files a "contact" report: the contact e-mail is required (it is how support answers),
// the phone is optional, and no affected account is needed.
func TestContactKindNeedsAContactEmailButNoAccount(t *testing.T) {
	r, _ := router(t)
	contact := func(mail, phone string) string {
		return fmt.Sprintf(`{"kind":"contact","description":"Quiero saber cómo participar en los eventos.","contact_email":%q,"contact_phone":%q}`, mail, phone)
	}
	for name, b := range map[string]string{
		"no e-mail":  contact("", "+593 99 123 4567"),
		"bad e-mail": contact("no-es-correo", ""),
		"bad phone":  contact("a-"+uuid.NewString()[:8]+"@test.io", "abc"),
	} {
		if rec := call(r, "POST", "/auth/access-reports", "", b); rec.Code != 400 {
			t.Errorf("%s: want 400, got %d %s", name, rec.Code, rec.Body)
		}
	}
	mail := "contacto-" + uuid.NewString()[:8] + "@test.io"
	if rec := call(r, "POST", "/auth/access-reports", "", contact(mail, "")); rec.Code != 201 {
		t.Fatalf("valid contact: %d %s", rec.Code, rec.Body)
	}
	rec := call(r, "GET", "/admin/access-reports/", "admin", "")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"kind":"contact"`) || !strings.Contains(rec.Body.String(), mail) {
		t.Fatalf("the admin must see the contact report: %d %s", rec.Code, rec.Body)
	}
}

func TestPublicFormIsRateLimitedPerAffectedEmail(t *testing.T) {
	r, _ := router(t)
	affected := "flood-" + uuid.NewString()[:8] + "@test.io"
	var last int
	for i := 0; i < 5; i++ {
		last = call(r, "POST", "/auth/access-reports", "", body(affected, "c@test.io", "")).Code
	}
	if last != 429 {
		t.Fatalf("the 4th+ report about the same e-mail must be throttled, got %d", last)
	}
}

// The module is for administrators only: no session, a player and any other role are refused.
func TestOnlyAdministratorsCanReadOrAttendReports(t *testing.T) {
	r, _ := router(t)
	affected := "priv-" + uuid.NewString()[:8] + "@test.io"
	call(r, "POST", "/auth/access-reports", "", body(affected, "c@test.io", ""))

	for _, role := range []string{"", "user"} {
		for _, req := range [][2]string{{"GET", "/admin/access-reports"}, {"PATCH", "/admin/access-reports/" + uuid.NewString()}} {
			rec := call(r, req[0], req[1], role, `{"status":"resolved"}`)
			want := 403
			if role == "" {
				want = 401
			}
			if rec.Code != want {
				t.Errorf("role %q %s %s: want %d, got %d", role, req[0], req[1], want, rec.Code)
			}
			if strings.Contains(rec.Body.String(), affected) {
				t.Error("a refused request must not see any report")
			}
		}
	}
}

func TestAdminListsAndMarksReports(t *testing.T) {
	r, _ := router(t)
	affected := "work-" + uuid.NewString()[:8] + "@test.io"
	rec := call(r, "POST", "/auth/access-reports", "", body(affected, "c@test.io", ""))
	var created CreatedResponse
	mustJSON(t, rec.Body.String(), &created)

	rec = call(r, "GET", "/admin/access-reports?status=pending", "admin", "")
	var list ListResponse
	mustJSON(t, rec.Body.String(), &list)
	var found *Report
	for i := range list.Items {
		if list.Items[i].ID == created.ID {
			found = &list.Items[i]
		}
	}
	if rec.Code != 200 || found == nil || found.AffectedEmail != affected || found.Status != StatusPending || list.Pending < 1 {
		t.Fatalf("pending list: %d %+v", rec.Code, list.Pending)
	}
	if call(r, "GET", "/admin/access-reports?status=hack", "admin", "").Code != 400 {
		t.Error("unknown status filter must be a 400")
	}
	if call(r, "PATCH", "/admin/access-reports/"+created.ID, "admin", `{"status":"nonsense"}`).Code != 400 {
		t.Error("unknown status must be a 400")
	}
	rec = call(r, "PATCH", "/admin/access-reports/"+created.ID, "admin", `{"status":"resolved","note":"Contacté a la persona y restablecí su contraseña."}`)
	var upd Report
	mustJSON(t, rec.Body.String(), &upd)
	if rec.Code != 200 || upd.Status != StatusResolved || upd.ReviewedBy == nil || upd.ReviewedAt == nil || upd.AdminNote == nil {
		t.Fatalf("mark resolved: %d %s", rec.Code, rec.Body)
	}
	if call(r, "PATCH", "/admin/access-reports/"+uuid.NewString(), "admin", `{"status":"resolved"}`).Code != 404 {
		t.Error("unknown report must be a 404")
	}
}

func mustJSON(t *testing.T, s string, v any) {
	t.Helper()
	if err := json.Unmarshal([]byte(s), v); err != nil {
		t.Fatalf("bad JSON %q: %v", s, err)
	}
}

// Phase 13C: the reports are top-level admin only; a moderador and a player both get 403.
func TestModeradorAndPlayerCannotReachTheReports(t *testing.T) {
	r, _ := router(t)
	for _, role := range []string{"moderador", "user"} {
		if c := call(r, "GET", "/admin/access-reports", role, "").Code; c != 403 {
			t.Errorf("GET as %s: want 403, got %d", role, c)
		}
		if c := call(r, "PATCH", "/admin/access-reports/"+uuid.NewString(), role, `{"status":"resolved"}`).Code; c != 403 {
			t.Errorf("PATCH as %s: want 403, got %d", role, c)
		}
	}
	if c := call(r, "GET", "/admin/access-reports", "", "").Code; c != 401 {
		t.Errorf("anonymous: want 401, got %d", c)
	}
	if c := call(r, "GET", "/admin/access-reports", "admin", "").Code; c != 200 {
		t.Errorf("admin: want 200, got %d", c)
	}
}
