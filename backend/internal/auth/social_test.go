package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/oidc"
	"ctf-platform/backend/internal/testutil"
)

func TestCheckNickname(t *testing.T) {
	for _, ok := range []string{"abc", "Kreighner", "a_b-c", "x1234567890123456789"} {
		if err := checkNickname(ok); err != nil {
			t.Errorf("%q should be valid: %v", ok, err)
		}
	}
	for _, bad := range []string{"", "ab", "x12345678901234567890", "con espacio", "tildé", "emoji😀", "a.b", "Admin", "ROOT", "soporte"} {
		if err := checkNickname(bad); err == nil {
			t.Errorf("%q should be rejected", bad)
		}
	}
}

// fakeIdent plays Logto: users by id, sessions are "tok-<id>" access tokens.
type fakeIdent struct {
	mu     sync.Mutex
	users  map[string]string // id -> primary e-mail
	made   []string
	pw     map[string]string // id -> password (recovery tests)
	killed []string          // ids whose sessions were revoked
}

func (f *fakeIdent) SetPassword(_ context.Context, id, password string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.pw == nil {
		f.pw = map[string]string{}
	}
	f.pw[id] = password
	return nil
}
func (f *fakeIdent) VerifyPassword(_ context.Context, id, password string) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.pw[id] == password, nil
}
func (f *fakeIdent) RevokeSessions(_ context.Context, id string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.killed = append(f.killed, id)
	return nil
}

func (f *fakeIdent) FindUserByEmail(_ context.Context, email string) (*logto.User, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for id, e := range f.users {
		if strings.EqualFold(e, email) {
			e := e
			return &logto.User{ID: id, PrimaryEmail: &e}, nil
		}
	}
	return nil, nil
}
func (f *fakeIdent) GetUser(_ context.Context, id string) (*logto.User, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	e, ok := f.users[id]
	if !ok {
		return nil, httpx.Unauthorized("Unauthorized")
	}
	return &logto.User{ID: id, PrimaryEmail: &e}, nil
}
func (f *fakeIdent) CreateUser(_ context.Context, email, password string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	id := "lg-" + uuid.NewString()[:12]
	f.users[id] = email
	if f.pw == nil {
		f.pw = map[string]string{}
	}
	f.pw[id] = password
	f.made = append(f.made, id)
	return id, nil
}
func (f *fakeIdent) LoginOneTime(ctx context.Context, email string) (*logto.Tokens, error) {
	u, _ := f.FindUserByEmail(ctx, email)
	if u == nil {
		return nil, httpx.Unauthorized("no such user")
	}
	return &logto.Tokens{AccessToken: "tok-" + u.ID, RefreshToken: "rt-" + u.ID, ExpiresIn: 3600}, nil
}

// Credentials (password login / refresh) for the legacy-account test.
func (f *fakeIdent) Login(ctx context.Context, identifier, _ string) (*logto.Tokens, error) {
	return f.LoginOneTime(ctx, identifier)
}
func (f *fakeIdent) Refresh(context.Context, string) (*logto.Tokens, error) { return nil, nil }
func (f *fakeIdent) Revoke(context.Context, string)                         {}

type tokVerifier struct{}

func (tokVerifier) Verify(_ context.Context, raw string) (*oidc.Claims, error) {
	if !strings.HasPrefix(raw, "tok-") {
		return nil, fmt.Errorf("invalid token")
	}
	c := &oidc.Claims{}
	c.Subject = strings.TrimPrefix(raw, "tok-")
	return c, nil
}

// fakeProvider answers like Google (userinfo) or GitHub (/user + /user/emails).
type fakeProfile struct {
	sub, email string
	verified   bool
}

func newFakeProvider(t *testing.T, kind string, p *fakeProfile) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		if r.Form.Get("code") != "good-code" {
			w.Write([]byte(`{"error":"bad_verification_code"}`)) // GitHub style: 200 + error
			return
		}
		w.Write([]byte(`{"access_token":"prov-token"}`))
	})
	mux.HandleFunc("/v1/userinfo", func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"sub": p.sub, "email": p.email, "email_verified": p.verified})
	})
	mux.HandleFunc("/user", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"id": %s, "email": "ignored-public@x.io"}`, p.sub)
	})
	mux.HandleFunc("/user/emails", func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode([]map[string]any{
			{"email": "secondary@x.io", "primary": false, "verified": true},
			{"email": p.email, "primary": true, "verified": p.verified},
		})
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

type socialEnv struct {
	conn  *sqlx.DB
	ident *fakeIdent
	soc   *Social
	h     http.Handler
	prof  *fakeProfile
}

func newSocialEnv(t *testing.T, kind string) *socialEnv {
	t.Helper()
	conn := testutil.DB(t)
	prof := &fakeProfile{}
	srv := newFakeProvider(t, kind, prof)
	ident := &fakeIdent{users: map[string]string{}}
	provs := map[string]*Provider{}
	switch kind {
	case "google":
		provs["google"] = &Provider{Name: "google", ClientID: "cid", ClientSecret: "sec", CallbackURL: "http://app/cb",
			AuthURL: srv.URL + "/auth", TokenURL: srv.URL + "/token", Scopes: "openid email", PKCE: true, APIBase: srv.URL, Profile: googleProfile}
	case "github":
		provs["github"] = &Provider{Name: "github", ClientID: "cid", ClientSecret: "sec", CallbackURL: "http://app/cb",
			AuthURL: srv.URL + "/auth", TokenURL: srv.URL + "/token", Scopes: "read:user user:email", APIBase: srv.URL, Profile: githubProfile}
	}
	svc := NewService(conn, nil, tokVerifier{}, ident)
	soc := NewSocial(svc, conn, ident, provs, "test-secret")
	r := chi.NewRouter()
	rec := NewRecovery(svc, conn, ident, "test-secret")
	NewHandler(svc, ident).WithSocial(soc).WithRecovery(rec).Routes(r)
	t.Cleanup(func() {
		conn.Exec(`DELETE FROM user_identities WHERE provider_user_id LIKE 'p-%'`)
		for id := range ident.users {
			conn.Exec(`DELETE FROM users WHERE logto_id = $1`, id)
			conn.Exec(`DELETE FROM account_security WHERE logto_id = $1`, id)
			conn.Exec(`DELETE FROM user_identities WHERE logto_id = $1`, id)
		}
	})
	return &socialEnv{conn: conn, ident: ident, soc: soc, h: r, prof: prof}
}

func (e *socialEnv) do(method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "10.9.9.9:1234"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, req)
	return rec
}

// run does start + callback with a fresh state and returns the callback answer.
func (e *socialEnv) run(t *testing.T, provider string) *httptest.ResponseRecorder {
	t.Helper()
	rec := e.do("POST", "/social/start", "", fmt.Sprintf(`{"provider":%q}`, provider))
	if rec.Code != 200 {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	var st SocialStartResponse
	json.Unmarshal(rec.Body.Bytes(), &st)
	return e.do("POST", "/social/callback", "", fmt.Sprintf(`{"provider":%q,"code":"good-code","state":%q}`, provider, st.State))
}

func uniq(t *testing.T) string { return "p-" + strings.ReplaceAll(uuid.NewString(), "-", "")[:20] }

func TestSocialStartBuildsAuthorizeURLAndListsOnlyConfigured(t *testing.T) {
	e := newSocialEnv(t, "google")
	rec := e.do("GET", "/social/providers", "", "")
	if rec.Body.String() != "{\"providers\":[\"google\"]}\n" {
		t.Errorf("providers: %q", rec.Body)
	}
	if rec := e.do("POST", "/social/start", "", `{"provider":"github"}`); rec.Code != 404 {
		t.Errorf("unconfigured provider: want 404, got %d", rec.Code)
	}
	rec = e.do("POST", "/social/start", "", `{"provider":"google"}`)
	var st SocialStartResponse
	json.Unmarshal(rec.Body.Bytes(), &st)
	u, _ := url.Parse(st.AuthorizeURL)
	q := u.Query()
	if q.Get("state") != st.State || q.Get("client_id") != "cid" || q.Get("redirect_uri") != "http://app/cb" ||
		q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" {
		t.Errorf("authorize URL: %s", st.AuthorizeURL)
	}
	if strings.Contains(st.AuthorizeURL, "sec") && strings.Contains(q.Encode(), "client_secret") {
		t.Error("the client secret must never be in the authorize URL")
	}
}

func TestSocialNewUserMustPickNicknameBeforeAccess(t *testing.T) {
	e := newSocialEnv(t, "google")
	e.prof.sub, e.prof.email, e.prof.verified = uniq(t), "new-"+uuid.NewString()[:8]+"@test.io", true

	rec := e.run(t, "google")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"status":"needs_nickname"`) || strings.Contains(rec.Body.String(), "access_token") {
		t.Fatalf("callback must answer with a ticket and NO session: %d %s", rec.Code, rec.Body)
	}
	if len(e.ident.made) != 1 {
		t.Fatalf("one identity should have been created, got %d", len(e.ident.made))
	}
	var tk NeedsNicknameResponse
	json.Unmarshal(rec.Body.Bytes(), &tk)

	// Invalid and taken nicknames are refused and do not burn the ticket.
	for _, bad := range []string{"ab", "con espacio", "admin"} {
		if rec := e.do("POST", "/nickname/complete", "", fmt.Sprintf(`{"ticket":%q,"nickname":%q}`, tk.Ticket, bad)); rec.Code != 400 {
			t.Errorf("nickname %q: want 400, got %d", bad, rec.Code)
		}
	}
	other := testutil.User(t, e.conn, "user", true, 0)
	taken := "tk" + uuid.NewString()[:8]
	e.conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, other, taken)
	if rec := e.do("POST", "/nickname/complete", "", fmt.Sprintf(`{"ticket":%q,"nickname":%q}`, tk.Ticket, strings.ToUpper(taken))); rec.Code != 409 {
		t.Errorf("taken nickname (any case): want 409, got %d", rec.Code)
	}
	if rec := e.do("POST", "/nickname/complete", "", `{"ticket":"forged.ticket","nickname":"valid_name"}`); rec.Code != 401 {
		t.Errorf("forged ticket: want 401, got %d", rec.Code)
	}

	nick := "ok" + uuid.NewString()[:8]
	rec = e.do("POST", "/nickname/complete", "", fmt.Sprintf(`{"ticket":%q,"nickname":%q}`, tk.Ticket, nick))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"access_token":"tok-`) || !strings.Contains(rec.Body.String(), `"nickname":"`+nick+`"`) {
		t.Fatalf("complete: %d %s", rec.Code, rec.Body)
	}
	// The ticket is spent: it cannot rename the account.
	if rec := e.do("POST", "/nickname/complete", "", fmt.Sprintf(`{"ticket":%q,"nickname":"other_name"}`, tk.Ticket)); rec.Code != 409 {
		t.Errorf("reused ticket: want 409, got %d", rec.Code)
	}
	// A second sign-in with the same provider account goes straight in (no new identity).
	rec = e.run(t, "google")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"access_token"`) || len(e.ident.made) != 1 {
		t.Errorf("returning user: %d %s (identities made: %d)", rec.Code, rec.Body, len(e.ident.made))
	}
}

// Anti pre-hijacking: an account made with e-mail + password is never linked by a provider sign-in, verified
// e-mail or not. The 409 carries the e-mail so the frontend can offer the support report.
func TestSocialNeverLinksAPasswordAccountAutomatically(t *testing.T) {
	e := newSocialEnv(t, "github")
	email := "mine-" + uuid.NewString()[:8] + "@test.io"
	e.ident.users["lg-existing"] = email
	e.prof.sub, e.prof.email = "424242", email

	for _, verified := range []bool{false, true} {
		e.prof.verified = verified
		rec := e.run(t, "github")
		if rec.Code != 409 || !strings.Contains(rec.Body.String(), AccountExistsPrefix+email) {
			t.Fatalf("verified=%v: want 409 %s<email>, got %d %s", verified, AccountExistsPrefix, rec.Code, rec.Body)
		}
	}
	var n int
	e.conn.Get(&n, `SELECT count(*) FROM user_identities WHERE provider = 'github' AND provider_user_id = '424242'`)
	if n != 0 {
		t.Fatal("a password account must never get a provider link from a sign-in")
	}
	if len(e.ident.made) != 0 {
		t.Error("no duplicate identity may be created")
	}
}

// An account that itself came from a provider (nobody knows its password) may gain a second provider, but
// only when that provider vouches for the e-mail.
func TestSocialOnlyAccountCanGainASecondVerifiedProvider(t *testing.T) {
	e := newSocialEnv(t, "github")
	email := "viaprov-" + uuid.NewString()[:8] + "@test.io"
	e.ident.users["lg-social"] = email
	if err := markSocialOnly(context.Background(), e.conn, "lg-social"); err != nil {
		t.Fatal(err)
	}
	e.prof.sub, e.prof.email = "434343", email

	e.prof.verified = false
	if rec := e.run(t, "github"); rec.Code != 409 {
		t.Fatalf("unverified e-mail: want 409, got %d %s", rec.Code, rec.Body)
	}
	e.prof.verified = true
	if rec := e.run(t, "github"); rec.Code != 200 || !strings.Contains(rec.Body.String(), "needs_nickname") {
		t.Fatalf("verified e-mail on a provider-born account: want link + ticket, got %d %s", rec.Code, rec.Body)
	}
	var n int
	e.conn.Get(&n, `SELECT count(*) FROM user_identities WHERE provider = 'github' AND provider_user_id = '434343' AND logto_id = 'lg-social'`)
	if n != 1 {
		t.Fatal("the second provider should be linked")
	}
	e.conn.Exec(`DELETE FROM user_identities WHERE provider_user_id = '434343'`)
}

func TestSocialRefusesToCreateAccountWithUnverifiedOrMissingEmail(t *testing.T) {
	e := newSocialEnv(t, "google")
	e.prof.sub = uniq(t)
	e.prof.email, e.prof.verified = "x-"+uuid.NewString()[:8]+"@test.io", false
	if rec := e.run(t, "google"); rec.Code != 400 || len(e.ident.made) != 0 {
		t.Errorf("unverified new e-mail: want 400 and no account, got %d (made %d)", rec.Code, len(e.ident.made))
	}
	e.prof.email, e.prof.verified = "", true
	if rec := e.run(t, "google"); rec.Code != 400 || len(e.ident.made) != 0 {
		t.Errorf("no e-mail: want 400 and no account, got %d", rec.Code)
	}
}

func TestSocialStateIsSingleUseAndBadCodeRejected(t *testing.T) {
	e := newSocialEnv(t, "google")
	e.prof.sub, e.prof.email, e.prof.verified = uniq(t), "s-"+uuid.NewString()[:8]+"@test.io", true
	rec := e.do("POST", "/social/start", "", `{"provider":"google"}`)
	var st SocialStartResponse
	json.Unmarshal(rec.Body.Bytes(), &st)
	cb := func(code, state string) int {
		return e.do("POST", "/social/callback", "", fmt.Sprintf(`{"provider":"google","code":%q,"state":%q}`, code, state)).Code
	}
	if c := cb("good-code", "never-issued"); c != 400 {
		t.Errorf("unknown state: %d", c)
	}
	if c := cb("bad-code", st.State); c != 400 {
		t.Errorf("bad code: %d", c)
	}
	// The failed attempt burnt the state: replaying it with a good code must not work.
	if c := cb("good-code", st.State); c != 400 {
		t.Errorf("replayed state: %d", c)
	}
	// An expired state is refused.
	rec = e.do("POST", "/social/start", "", `{"provider":"google"}`)
	json.Unmarshal(rec.Body.Bytes(), &st)
	e.conn.Exec(`UPDATE social_states SET created_at = now() - interval '11 minutes' WHERE state = $1`, st.State)
	if c := cb("good-code", st.State); c != 400 {
		t.Errorf("expired state: %d", c)
	}
}

func TestGithubUsesOnlyThePrimaryEmail(t *testing.T) {
	e := newSocialEnv(t, "github")
	e.prof.sub, e.prof.email, e.prof.verified = "777", "primary-"+uuid.NewString()[:8]+"@test.io", true
	defer e.conn.Exec(`DELETE FROM user_identities WHERE provider_user_id = '777'`)
	e.run(t, "github")
	for _, em := range e.ident.users {
		if em != e.prof.email {
			t.Errorf("account created with %q, want the primary %q", em, e.prof.email)
		}
	}
}

func TestTicketExpiryAndTampering(t *testing.T) {
	e := newSocialEnv(t, "google")
	good := e.soc.signTicket("lg-1")
	if id, err := e.soc.parseTicket(good); err != nil || id != "lg-1" {
		t.Fatalf("good ticket: %v %q", err, id)
	}
	p, sig, _ := strings.Cut(good, ".")
	for name, bad := range map[string]string{"tampered payload": p + "x." + sig, "tampered mac": p + "." + sig + "x", "no dot": "abc", "empty": ""} {
		if _, err := e.soc.parseTicket(bad); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
	other := NewSocial(e.soc.svc, e.conn, e.ident, nil, "another-secret")
	if _, err := other.parseTicket(good); err == nil {
		t.Error("a ticket signed with another key was accepted")
	}
	if _, err := e.soc.parseTicket(e.soc.signTicketUntil("lg-1", time.Now().Add(-time.Minute))); err == nil {
		t.Error("an expired ticket was accepted")
	}
}

func TestNicknameRequiredGuardAndSelfService(t *testing.T) {
	e := newSocialEnv(t, "google")
	email := "legacy-" + uuid.NewString()[:8] + "@test.io"
	e.ident.users["lg-legacy"] = email
	e.conn.Exec(`INSERT INTO users (email, role, is_active, box_credits, logto_id) VALUES ($1,'user',true,0,'lg-legacy')`, email)
	tok := "tok-lg-legacy"

	if rec := e.do("GET", "/me", tok, ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"nickname":null`) {
		t.Fatalf("/me must work without a nickname: %d %s", rec.Code, rec.Body)
	}
	if rec := e.do("PATCH", "/me/settings", tok, `{"reduce_motion":true}`); rec.Code != 403 || !strings.Contains(rec.Body.String(), NicknameRequiredMessage) {
		t.Fatalf("other routes must answer 403 NICKNAME_REQUIRED, got %d %s", rec.Code, rec.Body)
	}
	if rec := e.do("PUT", "/me/nickname", tok, `{"nickname":"no"}`); rec.Code != 400 {
		t.Errorf("invalid nickname: %d", rec.Code)
	}
	nick := "lg" + uuid.NewString()[:8]
	if rec := e.do("PUT", "/me/nickname", tok, fmt.Sprintf(`{"nickname":%q}`, nick)); rec.Code != 200 || !strings.Contains(rec.Body.String(), nick) {
		t.Fatalf("set nickname: %d %s", rec.Code, rec.Body)
	}
	if rec := e.do("PUT", "/me/nickname", tok, `{"nickname":"another_one"}`); rec.Code != 409 {
		t.Errorf("a nickname cannot be changed here: want 409, got %d", rec.Code)
	}
	if rec := e.do("PATCH", "/me/settings", tok, `{"reduce_motion":true}`); rec.Code != 200 {
		t.Errorf("after the nickname the account works: %d %s", rec.Code, rec.Body)
	}
}

func TestPasswordLoginOfAccountWithoutNicknameGetsTicketNotSession(t *testing.T) {
	e := newSocialEnv(t, "google")
	email := "pw-" + uuid.NewString()[:8] + "@test.io"
	e.ident.users["lg-pw"] = email
	e.conn.Exec(`INSERT INTO users (email, role, is_active, box_credits, logto_id) VALUES ($1,'user',true,0,'lg-pw')`, email)

	rec := e.do("POST", "/login", "", fmt.Sprintf(`{"identifier":%q,"password":"whatever1"}`, email))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"status":"needs_nickname"`) || strings.Contains(rec.Body.String(), "access_token") {
		t.Fatalf("legacy login: %d %s", rec.Code, rec.Body)
	}
	var tk NeedsNicknameResponse
	json.Unmarshal(rec.Body.Bytes(), &tk)
	nick := "pw" + uuid.NewString()[:8]
	rec = e.do("POST", "/nickname/complete", "", fmt.Sprintf(`{"ticket":%q,"nickname":%q}`, tk.Ticket, nick))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "access_token") {
		t.Fatalf("complete: %d %s", rec.Code, rec.Body)
	}
	// With a nickname, the next login is a normal one.
	rec = e.do("POST", "/login", "", fmt.Sprintf(`{"identifier":%q,"password":"whatever1"}`, email))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "access_token") {
		t.Errorf("login after nickname: %d %s", rec.Code, rec.Body)
	}
}

func TestNicknameAvailableEndpoint(t *testing.T) {
	e := newSocialEnv(t, "google")
	other := testutil.User(t, e.conn, "user", true, 0)
	used := "av" + uuid.NewString()[:8]
	e.conn.Exec(`UPDATE users SET nickname = $2 WHERE id = $1`, other, used)
	get := func(n string) string {
		return e.do("GET", "/nickname/available?nickname="+url.QueryEscape(n), "", "").Body.String()
	}
	if b := get("free" + uuid.NewString()[:6]); !strings.Contains(b, `"available":true`) {
		t.Errorf("free: %s", b)
	}
	if b := get(strings.ToUpper(used)); !strings.Contains(b, `"available":false`) {
		t.Errorf("taken: %s", b)
	}
	if b := get("a b"); !strings.Contains(b, `"available":false`) {
		t.Errorf("invalid: %s", b)
	}
}
