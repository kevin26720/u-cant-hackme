package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func svc(t *testing.T) *Service {
	t.Helper()
	return NewService(testutil.DB(t), &config.Config{JWTSecret: "s3cret", JWTExpiration: time.Hour}, nil, nil)
}

func call(h http.Handler, token string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/x", nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestJWTRoundTripAndTampering(t *testing.T) {
	s := NewService(nil, &config.Config{JWTSecret: "a", JWTExpiration: time.Hour}, nil, nil)
	tok, _ := s.Sign("uid-1", "a@b.c")
	c, err := s.Parse(tok)
	if err != nil || c.Subject != "uid-1" || c.Email != "a@b.c" {
		t.Fatalf("%+v %v", c, err)
	}
	other := NewService(nil, &config.Config{JWTSecret: "b", JWTExpiration: time.Hour}, nil, nil)
	if _, err := other.Parse(tok); err == nil {
		t.Fatal("token signed with another secret must be rejected")
	}
	expired := NewService(nil, &config.Config{JWTSecret: "a", JWTExpiration: -time.Minute}, nil, nil)
	old, _ := expired.Sign("uid", "e")
	if _, err := s.Parse(old); err == nil {
		t.Fatal("expired token must be rejected")
	}
	none, _ := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{"sub": "x"}).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := s.Parse(none); err == nil {
		t.Fatal("alg=none must be rejected")
	}
}

func TestRequiredAndRoleGuards(t *testing.T) {
	s := svc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	admin := testutil.User(t, s.db, "admin", true, 0)
	off := testutil.User(t, s.db, "user", false, 0)
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, _ := httpx.UserFrom(r.Context())
		w.Write([]byte(u.Role))
	})
	h := s.Required(ok)
	adminOnly := s.Required(Role("admin")(ok))
	tok := func(id string) string { v, _ := s.Sign(id, "x"); return v }

	if c := call(h, "").Code; c != 401 {
		t.Errorf("no token: %d", c)
	}
	if c := call(h, "garbage").Code; c != 401 {
		t.Errorf("bad token: %d", c)
	}
	if rec := call(h, tok(user)); rec.Code != 200 || rec.Body.String() != "user" {
		t.Errorf("valid user: %d %s", rec.Code, rec.Body)
	}
	if c := call(h, tok(off)).Code; c != 401 {
		t.Errorf("deactivated user must be rejected, got %d", c)
	}
	if c := call(adminOnly, tok(user)).Code; c != 403 {
		t.Errorf("user on admin route: %d", c)
	}
	if c := call(adminOnly, tok(admin)).Code; c != 200 {
		t.Errorf("admin on admin route: %d", c)
	}
}
