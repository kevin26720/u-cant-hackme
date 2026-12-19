package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/oidc"
	"ctf-platform/backend/internal/testutil"
)

// fakeVerifier maps opaque test tokens to a Logto `sub`; anything else is rejected.
type fakeVerifier map[string]string

func (f fakeVerifier) Verify(_ context.Context, raw string) (*oidc.Claims, error) {
	sub, ok := f[raw]
	if !ok {
		return nil, errors.New("invalid token")
	}
	c := &oidc.Claims{}
	c.Subject = sub
	return c, nil
}

// fakeDir is the Logto directory: sub → primary e-mail.
type fakeDir map[string]string

func (f fakeDir) GetUser(_ context.Context, id string) (*logto.User, error) {
	email, ok := f[id]
	if !ok {
		return nil, httpx.Unauthorized("Unauthorized")
	}
	return &logto.User{ID: id, PrimaryEmail: &email}, nil
}

// withNickname gives the users a nickname: without one Required answers 403 NICKNAME_REQUIRED.
func withNickname(t *testing.T, conn *sqlx.DB, ids ...string) {
	t.Helper()
	for _, id := range ids {
		if _, err := conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, id, "t"+strings.ReplaceAll(id, "-", "")[:15]); err != nil {
			t.Fatal(err)
		}
	}
}

func call(h http.Handler, header string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/x", nil)
	if header != "" {
		req.Header.Set("Authorization", header)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestBearerToken(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"Bearer abc", "abc", true},
		{"bearer abc", "abc", true},
		{"Bearer ", "", false},
		{"Bearer", "", false},
		{"Basic abc", "", false},
		{"", "", false},
	}
	for _, c := range cases {
		got, ok := BearerToken(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("BearerToken(%q) = %q,%v want %q,%v", c.in, got, ok, c.want, c.ok)
		}
	}
}

func TestRequiredRejectsMissingOrInvalidTokenWithoutTouchingDB(t *testing.T) {
	s := NewService(nil, nil, fakeVerifier{}, fakeDir{})
	h := s.Required(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("handler must not run") }))
	for _, header := range []string{"", "Bearer ", "Bearer garbage", "Basic abc"} {
		if c := call(h, header).Code; c != http.StatusUnauthorized {
			t.Errorf("header %q: got %d, want 401", header, c)
		}
	}
}

func TestRequiredAndRoleGuards(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	admin := testutil.User(t, conn, "admin", true, 0)
	off := testutil.User(t, conn, "user", false, 0)
	withNickname(t, conn, user, admin, off)

	sub := func(id string) string {
		var l string
		if err := conn.Get(&l, `SELECT logto_id FROM users WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
		return l
	}
	s := NewService(conn, nil, fakeVerifier{"u": sub(user), "a": sub(admin), "off": sub(off)}, fakeDir{})

	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, _ := httpx.UserFrom(r.Context())
		w.Write([]byte(u.Role))
	})
	h := s.Required(ok)
	adminOnly := s.Required(Role("admin")(ok))

	if c := call(h, "").Code; c != 401 {
		t.Errorf("no token: %d", c)
	}
	if c := call(h, "Bearer garbage").Code; c != 401 {
		t.Errorf("bad token: %d", c)
	}
	if rec := call(h, "Bearer u"); rec.Code != 200 || rec.Body.String() != "user" {
		t.Errorf("valid user: %d %s", rec.Code, rec.Body)
	}
	if c := call(h, "Bearer off").Code; c != 401 {
		t.Errorf("deactivated user must be rejected, got %d", c)
	}
	if c := call(adminOnly, "Bearer u").Code; c != 403 {
		t.Errorf("user on admin route: %d", c)
	}
	if c := call(adminOnly, "Bearer a").Code; c != 200 {
		t.Errorf("admin on admin route: %d", c)
	}
}

func TestFirstSeenIdentityIsProvisioned(t *testing.T) {
	conn := testutil.DB(t)
	email := "new-" + strings.ReplaceAll(t.Name(), "/", "_") + "@test.io"
	s := NewService(conn, nil, fakeVerifier{"t": "logto-new"}, fakeDir{"logto-new": strings.ToUpper(email)})
	t.Cleanup(func() { conn.Exec(`DELETE FROM users WHERE logto_id = 'logto-new'`) })

	u, err := s.Authenticate(context.Background(), "t")
	if err != nil {
		t.Fatal(err)
	}
	if u.Email != strings.ToLower(email) || u.Role != "user" || u.BoxCredits != 0 || u.ReduceMotion || !u.IsActive {
		t.Fatalf("unexpected provisioned user: %+v", u)
	}
	again, err := s.Authenticate(context.Background(), "t")
	if err != nil || again.ID != u.ID {
		t.Fatalf("second request must reuse the same row: %+v %v", again, err)
	}
}

func TestLegacyAccountIsLinkedByEmailOnce(t *testing.T) {
	conn := testutil.DB(t)
	var id string
	email := "legacy-" + strings.ReplaceAll(t.Name(), "/", "_") + "@test.io"
	if err := conn.Get(&id, `INSERT INTO users (email, role) VALUES ($1,'user') RETURNING id`, email); err != nil {
		t.Fatal(err)
	}
	conn.Exec(`DELETE FROM users WHERE logto_id IN ('logto-a','logto-b')`)
	t.Cleanup(func() { conn.Exec(`DELETE FROM users WHERE id = $1 OR logto_id IN ('logto-a','logto-b')`, id) })

	s := NewService(conn, nil, fakeVerifier{"a": "logto-a", "b": "logto-b"}, fakeDir{"logto-a": email, "logto-b": email})
	u, err := s.Authenticate(context.Background(), "a")
	if err != nil || u.ID != id || u.Role != "user" {
		t.Fatalf("legacy row must be linked: %+v %v", u, err)
	}
	// A second, different Logto identity with the same e-mail must NOT take over the row.
	if _, err := s.Authenticate(context.Background(), "b"); err == nil {
		t.Fatal("a different identity with the same e-mail must be refused")
	}
}

// Hardening: an unlinked row with an elevated role must never be inherited by
// whoever signs up with its e-mail (Logto sign-up does not prove ownership).
func TestElevatedLegacyAccountIsNotAutoLinked(t *testing.T) {
	conn := testutil.DB(t)
	var id string
	email := "elevated-" + strings.ReplaceAll(t.Name(), "/", "_") + "@test.io"
	if err := conn.Get(&id, `INSERT INTO users (email, role) VALUES ($1,'admin') RETURNING id`, email); err != nil {
		t.Fatal(err)
	}
	conn.Exec(`DELETE FROM users WHERE logto_id = 'logto-evil'`)
	t.Cleanup(func() { conn.Exec(`DELETE FROM users WHERE id = $1 OR logto_id = 'logto-evil'`, id) })

	s := NewService(conn, nil, fakeVerifier{"e": "logto-evil"}, fakeDir{"logto-evil": email})
	if u, err := s.Authenticate(context.Background(), "e"); err == nil {
		t.Fatalf("admin legacy row was adopted by e-mail: %+v", u)
	}
	var linked *string
	if err := conn.Get(&linked, `SELECT logto_id FROM users WHERE id = $1`, id); err != nil || linked != nil {
		t.Fatalf("legacy admin row must stay unlinked: %v %v", linked, err)
	}
}

func TestUsernameOnlyIdentityGetsPlaceholderEmail(t *testing.T) {
	conn := testutil.DB(t)
	conn.Exec(`DELETE FROM users WHERE logto_id = 'logto-noemail'`)
	t.Cleanup(func() { conn.Exec(`DELETE FROM users WHERE logto_id = 'logto-noemail'`) })
	s := NewService(conn, nil, fakeVerifier{"t": "logto-noemail"}, noEmailDir{})

	u, err := s.Authenticate(context.Background(), "t")
	if err != nil {
		t.Fatal(err)
	}
	if u.Email != "kevinprueba.logto-noemail@logto.invalid" || u.Role != "user" {
		t.Fatalf("unexpected placeholder user: %+v", u)
	}
	again, err := s.Authenticate(context.Background(), "t")
	if err != nil || again.ID != u.ID {
		t.Fatalf("second request must reuse the row: %+v %v", again, err)
	}
}

type noEmailDir struct{}

func (noEmailDir) GetUser(_ context.Context, id string) (*logto.User, error) {
	name := "KevinPrueba"
	return &logto.User{ID: id, Username: &name}, nil
}

// Phase 9A: PATCH /auth/me/settings stores reduce_motion for the caller only and GET /auth/me returns it.
func TestSettingsPatchStoresReduceMotion(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	other := testutil.User(t, conn, "user", true, 0)
	withNickname(t, conn, user, other)
	var sub string
	if err := conn.Get(&sub, `SELECT logto_id FROM users WHERE id = $1`, user); err != nil {
		t.Fatal(err)
	}
	r := chi.NewRouter()
	NewHandler(NewService(conn, nil, fakeVerifier{"u": sub}, fakeDir{}), nil).Routes(r)
	do := func(method, path, token, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}
	stored := func(id string) bool {
		var v bool
		if err := conn.Get(&v, `SELECT reduce_motion FROM users WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
		return v
	}

	if rec := do(http.MethodGet, "/me", "u", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"reduce_motion":false`) {
		t.Fatalf("GET /me before: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodPatch, "/me/settings", "", `{"reduce_motion":true}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("without a token: want 401, got %d", rec.Code)
	}
	for _, bad := range []string{`{}`, `{"reduce_motion":null}`, `{"reduce_motion":"yes"}`, `{"reduce_motion":true,"role":"admin"}`, ``} {
		if rec := do(http.MethodPatch, "/me/settings", "u", bad); rec.Code != http.StatusBadRequest {
			t.Errorf("body %q: want 400, got %d %s", bad, rec.Code, rec.Body)
		}
	}
	if stored(user) {
		t.Fatal("a refused PATCH changed reduce_motion")
	}
	rec := do(http.MethodPatch, "/me/settings", "u", `{"reduce_motion":true}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"reduce_motion":true`) || !stored(user) {
		t.Fatalf("PATCH true: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/me", "u", ""); !strings.Contains(rec.Body.String(), `"reduce_motion":true`) {
		t.Errorf("GET /me after: %s", rec.Body)
	}
	if stored(other) {
		t.Error("another user's setting changed")
	}
	if rec := do(http.MethodPatch, "/me/settings", "u", `{"reduce_motion":false}`); rec.Code != 200 || stored(user) {
		t.Errorf("PATCH false: %d %s", rec.Code, rec.Body)
	}
}

func TestCertOrphanedWhenUserIsGoneOrDisabled(t *testing.T) {
	conn := testutil.DB(t)
	active := testutil.User(t, conn, "user", true, 0)
	off := testutil.User(t, conn, "user", false, 0)
	s := NewService(conn, nil, fakeVerifier{}, fakeDir{})
	ctx := context.Background()
	if s.certOrphaned(ctx, active) {
		t.Fatal("an active user's certificate must be kept")
	}
	if !s.certOrphaned(ctx, off) {
		t.Fatal("a disabled user's certificate must be revoked")
	}
	if !s.certOrphaned(ctx, "00000000-0000-0000-0000-000000000000") {
		t.Fatal("the certificate of a deleted user must be revoked")
	}
}

