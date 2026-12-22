package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"ctf-platform/backend/internal/logto"
)

// pwCreds is the identity provider of these tests: like Logto it knows accounts by e-mail only and checks the password.
type pwCreds struct{ *fakeIdent }

func (c pwCreds) Login(ctx context.Context, identifier, password string) (*logto.Tokens, error) {
	if password != "Right-pass-1" {
		return nil, logto.ErrInvalidCredentials
	}
	tk, err := c.fakeIdent.Login(ctx, identifier, password)
	if err != nil {
		return nil, logto.ErrInvalidCredentials // Logto answers the same for an unknown identifier
	}
	return tk, nil
}

// loginEnv returns a login endpoint plus a helper that creates accounts (email, nickname, active).
func loginEnv(t *testing.T) (post func(identifier, password string) *httptest.ResponseRecorder, mk func(nick string, active bool) string) {
	t.Helper()
	e := newSocialEnv(t, "google")
	r := chi.NewRouter()
	NewHandler(NewService(e.conn, nil, tokVerifier{}, e.ident), pwCreds{e.ident}).Routes(r)
	post = func(identifier, password string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/login", strings.NewReader(fmt.Sprintf(`{"identifier":%q,"password":%q}`, identifier, password)))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}
	mk = func(nick string, active bool) string {
		id := "lg-" + uuid.NewString()[:10]
		email := "li-" + uuid.NewString()[:8] + "@test.io"
		e.ident.users[id] = email
		if _, err := e.conn.Exec(`INSERT INTO users (email, role, is_active, box_credits, logto_id, nickname) VALUES ($1,'user',$2,0,$3,$4)`,
			email, active, id, nick); err != nil {
			t.Fatal(err)
		}
		return email
	}
	return
}

func nick() string { return "n" + strings.ReplaceAll(uuid.NewString(), "-", "")[:10] }

func TestLoginWithEmailOrNicknameAnyCase(t *testing.T) {
	post, mk := loginEnv(t)
	n := nick()
	email := mk(n, true)
	for _, id := range []string{email, strings.ToUpper(email), n, strings.ToUpper(n), "  " + n + "  "} {
		if rec := post(id, "Right-pass-1"); rec.Code != 200 || !strings.Contains(rec.Body.String(), "access_token") {
			t.Errorf("login with %q: want 200 + token, got %d %s", id, rec.Code, rec.Body)
		}
	}
}

func TestLoginRejectsInactiveAccountByEmailAndNickname(t *testing.T) {
	post, mk := loginEnv(t)
	n := nick()
	email := mk(n, false)
	for _, id := range []string{email, n} {
		rec := post(id, "Right-pass-1")
		if rec.Code != 401 || strings.Contains(rec.Body.String(), "access_token") {
			t.Errorf("inactive account via %q: want 401 and no token, got %d %s", id, rec.Code, rec.Body)
		}
	}
}

func TestLoginFailuresAreGenericAndIdentical(t *testing.T) {
	post, mk := loginEnv(t)
	n := nick()
	email := mk(n, true)
	msg := func(rec *httptest.ResponseRecorder) string { // the body minus its timestamp
		var b struct {
			Error   string `json:"error"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &b)
		return b.Error + "|" + b.Message
	}
	want := post("nobody-"+nick(), "Right-pass-1")
	if want.Code != 401 {
		t.Fatalf("unknown nickname: want 401, got %d %s", want.Code, want.Body)
	}
	for _, c := range [][2]string{{n, "bad-pass"}, {email, "bad-pass"}, {"ghost-" + nick() + "@test.io", "Right-pass-1"}, {"ghost-" + nick(), "bad-pass"}} {
		rec := post(c[0], c[1])
		if rec.Code != 401 || msg(rec) != msg(want) {
			t.Errorf("%q: want the same generic 401 (%s), got %d %s", c[0], msg(want), rec.Code, msg(rec))
		}
	}
}

func TestLoginThrottleIsSharedByEmailAndNickname(t *testing.T) {
	post, mk := loginEnv(t)
	n := nick()
	email := mk(n, true)
	for i := 0; i < 8; i++ {
		id := n
		if i%2 == 1 {
			id = email
		}
		if rec := post(id, "bad-pass"); rec.Code != 401 {
			t.Fatalf("attempt %d: want 401, got %d", i, rec.Code)
		}
	}
	// The account is locked out whichever way it is named, even with the right password.
	for _, id := range []string{n, email, strings.ToUpper(n)} {
		if rec := post(id, "Right-pass-1"); rec.Code != 429 {
			t.Errorf("%q after 8 failures: want 429, got %d %s", id, rec.Code, rec.Body)
		}
	}
}
