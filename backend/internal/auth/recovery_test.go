package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/google/uuid"
)

var codeShape = regexp.MustCompile(`^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$`)

type registered struct {
	email, password, token, code, logtoID string
}

// register signs a new password account up through the real handler.
func (e *socialEnv) register(t *testing.T) registered {
	t.Helper()
	r := registered{email: "rec-" + uuid.NewString()[:8] + "@test.io", password: "Passw0rd-" + uuid.NewString()[:6]}
	rec := e.do("POST", "/register", "", fmt.Sprintf(`{"email":%q,"password":%q,"nickname":"r%s"}`, r.email, r.password, uuid.NewString()[:8]))
	if rec.Code != 201 {
		t.Fatalf("register: %d %s", rec.Code, rec.Body)
	}
	var out struct {
		AccessToken  string `json:"access_token"`
		RecoveryCode string `json:"recovery_code"`
	}
	json.Unmarshal(rec.Body.Bytes(), &out)
	r.token, r.code = out.AccessToken, out.RecoveryCode
	r.logtoID = strings.TrimPrefix(r.token, "tok-")
	return r
}

func (e *socialEnv) reset(email, code, pw string) (int, string) {
	rec := e.do("POST", "/forgot-password/reset", "", fmt.Sprintf(`{"email":%q,"recovery_code":%q,"new_password":%q}`, email, code, pw))
	return rec.Code, rec.Body.String()
}

func TestRegisterIssuesARecoveryCodeShownOnceAndStoredOnlyAsHash(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	if !codeShape.MatchString(r.code) {
		t.Fatalf("recovery code shape: %q", r.code)
	}
	var hash string
	if err := e.conn.Get(&hash, `SELECT recovery_hash FROM account_security WHERE logto_id = $1`, r.logtoID); err != nil {
		t.Fatal(err)
	}
	if hash == "" || strings.Contains(hash, strings.ReplaceAll(r.code, "-", "")) {
		t.Fatalf("only a hash may be stored, got %q", hash)
	}
	// /me tells Settings what to offer.
	rec := e.do("GET", "/me", r.token, "")
	if !strings.Contains(rec.Body.String(), `"has_password":true`) || !strings.Contains(rec.Body.String(), `"has_recovery_code":true`) {
		t.Errorf("profile flags: %s", rec.Body)
	}
}

func TestResetWithTheCodeSetsPasswordRotatesCodeAndClosesSessions(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)

	// Sloppy typing is forgiven: lower case, spaces instead of dashes.
	sloppy := strings.ToLower(strings.ReplaceAll(r.code, "-", " "))
	code, body := e.reset(r.email, sloppy, "NewPassw0rd!")
	if code != 200 {
		t.Fatalf("reset: %d %s", code, body)
	}
	var out ResetPasswordResponse
	json.Unmarshal([]byte(body), &out)
	if !codeShape.MatchString(out.RecoveryCode) || out.RecoveryCode == r.code {
		t.Fatalf("a NEW code must come back, got %q", out.RecoveryCode)
	}
	if e.ident.pw[r.logtoID] != "NewPassw0rd!" {
		t.Error("the password was not changed in the identity provider")
	}
	if len(e.ident.killed) != 1 || e.ident.killed[0] != r.logtoID {
		t.Errorf("every session must be closed: %v", e.ident.killed)
	}
	// The used code is dead; the new one works once.
	if code, _ := e.reset(r.email, r.code, "Another1Pass"); code != 400 {
		t.Errorf("a used code must stop working: %d", code)
	}
	if code, _ := e.reset(r.email, out.RecoveryCode, "Another1Pass"); code != 200 {
		t.Errorf("the new code should work: %d", code)
	}
}

// Every failure answers the same, so the form cannot tell who is registered.
func TestResetFailuresAreIndistinguishable(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)

	// an administrator with a valid code
	adm := e.register(t)
	e.conn.Exec(`UPDATE users SET role = 'admin' WHERE logto_id = $1`, adm.logtoID)
	// an account born from Google (nobody knows its password), even with a code in the table
	socialEmail := "soc-" + uuid.NewString()[:8] + "@test.io"
	e.ident.users["lg-socialonly"] = socialEmail
	markSocialOnly(context.Background(), e.conn, "lg-socialonly")
	rc := NewRecovery(e.soc.svc, e.conn, e.ident, "test-secret")
	socialCode, _ := rc.Issue(context.Background(), "lg-socialonly")
	// an account that predates recovery codes: no code at all
	legacy := "leg-" + uuid.NewString()[:8] + "@test.io"
	e.ident.users["lg-nocode"] = legacy

	cases := map[string][2]string{
		"unknown e-mail": {"nobody-" + uuid.NewString()[:8] + "@test.io", r.code},
		"wrong code":     {r.email, "AAAA-BBBB-CCCC-DDDD"},
		"admin":          {adm.email, adm.code},
		"social only":    {socialEmail, socialCode},
		"no code yet":    {legacy, "AAAA-BBBB-CCCC-DDDD"},
	}
	var first string
	for name, c := range cases {
		code, body := e.reset(c[0], c[1], "NewPassw0rd!")
		var msg struct {
			Message string `json:"message"`
		}
		json.Unmarshal([]byte(body), &msg)
		if code != 400 || msg.Message != ResetFailedMessage {
			t.Errorf("%s: want the generic 400, got %d %s", name, code, body)
		}
		if first == "" {
			first = msg.Message
		} else if msg.Message != first {
			t.Errorf("%s: the answer differs from the others", name)
		}
	}
	if e.ident.pw[adm.logtoID] != adm.password {
		t.Error("an administrator password must not change through recovery")
	}
	if e.ident.pw["lg-socialonly"] != "" {
		t.Error("a provider-only account must not get a password through recovery")
	}
}

func TestResetIsRateLimitedPerEmail(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	var last int
	for i := 0; i < 8; i++ {
		last, _ = e.reset(r.email, "AAAA-BBBB-CCCC-DDDD", "NewPassw0rd!")
	}
	if last != 429 {
		t.Fatalf("after many failed tries the e-mail must be throttled, got %d", last)
	}
	// Even the right code is refused while throttled (no brute-force oracle).
	if code, _ := e.reset(r.email, r.code, "NewPassw0rd!"); code != 429 {
		t.Errorf("throttled: want 429, got %d", code)
	}
}

func TestResetPasswordPolicyAndAudit(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	if code, _ := e.reset(r.email, r.code, "short"); code != 400 {
		t.Errorf("a 5-character password must be refused by validation: %d", code)
	}
	e.reset(r.email, "AAAA-BBBB-CCCC-DDDD", "NewPassw0rd!") // failed
	e.reset(r.email, r.code, "NewPassw0rd!")                // ok
	var failed, okRows int
	e.conn.Get(&failed, `SELECT count(*) FROM audit_logs al JOIN users u ON u.id = al.user_id WHERE u.logto_id = $1 AND al.action = 'auth.password_reset_failed'`, r.logtoID)
	e.conn.Get(&okRows, `SELECT count(*) FROM audit_logs al JOIN users u ON u.id = al.user_id WHERE u.logto_id = $1 AND al.action = 'auth.password_reset'`, r.logtoID)
	if failed != 1 || okRows != 1 {
		t.Errorf("audit rows: failed=%d ok=%d (want 1 and 1)", failed, okRows)
	}
	var leaked int
	e.conn.Get(&leaked, `SELECT count(*) FROM audit_logs WHERE action LIKE 'auth.password_reset%' AND metadata::text ILIKE '%NewPassw0rd%'`)
	if leaked != 0 {
		t.Error("a password must never reach the audit trail")
	}
}

func TestChangePasswordNeedsTheCurrentOneAndOpensAFreshSession(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)

	rec := e.do("POST", "/me/password", r.token, `{"current_password":"wrong-password","new_password":"BrandNew-Pass1"}`)
	if rec.Code != 400 || !strings.Contains(rec.Body.String(), "contraseña actual") {
		t.Fatalf("wrong current password: %d %s", rec.Code, rec.Body)
	}
	if rec := e.do("POST", "/me/password", "", `{"current_password":"x","new_password":"BrandNew-Pass1"}`); rec.Code != 401 {
		t.Errorf("no session: want 401, got %d", rec.Code)
	}
	rec = e.do("POST", "/me/password", r.token, fmt.Sprintf(`{"current_password":%q,"new_password":%q}`, r.password, r.password))
	if rec.Code != 400 {
		t.Errorf("same password: want 400, got %d", rec.Code)
	}
	rec = e.do("POST", "/me/password", r.token, fmt.Sprintf(`{"current_password":%q,"new_password":"BrandNew-Pass1"}`, r.password))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"access_token"`) {
		t.Fatalf("change: %d %s", rec.Code, rec.Body)
	}
	if e.ident.pw[r.logtoID] != "BrandNew-Pass1" || len(e.ident.killed) != 1 {
		t.Error("password not changed or sessions not closed")
	}
}

func TestChangePasswordIsRefusedToProviderOnlyAccounts(t *testing.T) {
	e := newSocialEnv(t, "google")
	e.prof.sub, e.prof.email, e.prof.verified = uniq(t), "g-"+uuid.NewString()[:8]+"@test.io", true
	var tk NeedsNicknameResponse
	json.Unmarshal(e.run(t, "google").Body.Bytes(), &tk)
	rec := e.do("POST", "/nickname/complete", "", fmt.Sprintf(`{"ticket":%q,"nickname":"g%s"}`, tk.Ticket, uuid.NewString()[:8]))
	var s struct {
		AccessToken string `json:"access_token"`
	}
	json.Unmarshal(rec.Body.Bytes(), &s)
	if rec := e.do("POST", "/me/password", s.AccessToken, `{"current_password":"whatever1","new_password":"BrandNew-Pass1"}`); rec.Code != 400 {
		t.Errorf("provider-only account: want 400, got %d %s", rec.Code, rec.Body)
	}
	if rec := e.do("GET", "/me", s.AccessToken, ""); !strings.Contains(rec.Body.String(), `"has_password":false`) {
		t.Errorf("profile must say there is no password: %s", rec.Body)
	}
}

func TestRegenerateCodeNeedsPasswordAndKillsTheOldCode(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	if rec := e.do("POST", "/me/recovery-code", r.token, `{"password":"nope-nope-1"}`); rec.Code != 400 {
		t.Fatalf("wrong password: want 400, got %d", rec.Code)
	}
	rec := e.do("POST", "/me/recovery-code", r.token, fmt.Sprintf(`{"password":%q}`, r.password))
	var out RecoveryCodeResponse
	json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || !codeShape.MatchString(out.RecoveryCode) || out.RecoveryCode == r.code {
		t.Fatalf("regenerate: %d %s", rec.Code, rec.Body)
	}
	if code, _ := e.reset(r.email, r.code, "NewPassw0rd!"); code != 400 {
		t.Errorf("the previous code must die: %d", code)
	}
	if code, _ := e.reset(r.email, out.RecoveryCode, "NewPassw0rd!"); code != 200 {
		t.Errorf("the new code must work: %d", code)
	}
}

func TestAdministratorsGetNoRecoveryCodeFromSettings(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	e.conn.Exec(`UPDATE users SET role = 'admin' WHERE logto_id = $1`, r.logtoID)
	if rec := e.do("POST", "/me/recovery-code", r.token, fmt.Sprintf(`{"password":%q}`, r.password)); rec.Code != 403 {
		t.Errorf("admin: want 403, got %d %s", rec.Code, rec.Body)
	}
}

// Linking a provider FROM SETTINGS is the other half of the anti pre-hijacking rule.
func TestLinkProviderFromSettings(t *testing.T) {
	e := newSocialEnv(t, "github")
	r := e.register(t)
	other := e.register(t)
	e.prof.sub, e.prof.email, e.prof.verified = "5551234", "whatever@elsewhere.io", true // a DIFFERENT e-mail: ownership comes from the session

	start := func(token string) SocialStartResponse {
		rec := e.do("POST", "/social/link/start", token, `{"provider":"github"}`)
		if rec.Code != 200 {
			t.Fatalf("link start: %d %s", rec.Code, rec.Body)
		}
		var st SocialStartResponse
		json.Unmarshal(rec.Body.Bytes(), &st)
		return st
	}
	cb := func(token, state string) (int, string) {
		rec := e.do("POST", "/social/callback", token, fmt.Sprintf(`{"provider":"github","code":"good-code","state":%q}`, state))
		return rec.Code, rec.Body.String()
	}
	if rec := e.do("POST", "/social/link/start", "", `{"provider":"github"}`); rec.Code != 401 {
		t.Errorf("link start needs a session: %d", rec.Code)
	}

	// Another signed-in user (or nobody) cannot finish someone else's link.
	st := start(r.token)
	if code, _ := cb(other.token, st.State); code != 401 {
		t.Errorf("another user: want 401, got %d", code)
	}
	st = start(r.token)
	if code, _ := cb("", st.State); code != 401 {
		t.Errorf("no session: want 401, got %d", code)
	}

	st = start(r.token)
	code, body := cb(r.token, st.State)
	if code != 200 || !strings.Contains(body, `"status":"linked"`) || strings.Contains(body, "access_token") {
		t.Fatalf("link: %d %s", code, body)
	}
	if rec := e.do("GET", "/me", r.token, ""); !strings.Contains(rec.Body.String(), `"linked_providers":["github"]`) {
		t.Errorf("profile must list the provider: %s", rec.Body)
	}
	// Now the provider signs in to THAT account.
	if rec := e.run(t, "github"); rec.Code != 200 || !strings.Contains(rec.Body.String(), "tok-"+r.logtoID) {
		t.Errorf("sign-in through the linked provider: %d %s", rec.Code, rec.Body)
	}
	// The same provider account cannot be attached to a second user.
	st = start(other.token)
	if code, _ := cb(other.token, st.State); code != 409 {
		t.Errorf("provider account already linked elsewhere: want 409, got %d", code)
	}
	e.conn.Exec(`DELETE FROM user_identities WHERE provider_user_id = '5551234'`)
}
