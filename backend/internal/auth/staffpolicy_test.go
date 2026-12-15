package auth

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestIsStaffEmail(t *testing.T) {
	for in, want := range map[string]bool{"a@uchm.com": true, " A@UCHM.COM ": true, "a@uchm.com.evil.io": false, "a@mail.com": false, "a@xuchm.com": false, "": false} {
		if got := IsStaffEmail(in); got != want {
			t.Errorf("IsStaffEmail(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestPublicRegistrationRefusesTheReservedDomain(t *testing.T) {
	e := newSocialEnv(t, "google")
	for _, email := range []string{"mod-" + uuid.NewString()[:6] + "@uchm.com", "MOD-" + uuid.NewString()[:6] + "@UCHM.com"} {
		rec := e.do("POST", "/register", "", fmt.Sprintf(`{"email":%q,"password":"Passw0rd-123456","nickname":"m%s"}`, email, uuid.NewString()[:8]))
		if rec.Code != 400 || !strings.Contains(rec.Body.String(), "reservado") {
			t.Errorf("%s: want 400 reserved, got %d %s", email, rec.Code, rec.Body)
		}
	}
	if len(e.ident.made) != 0 {
		t.Error("no identity may be created for a reserved address")
	}
}

func TestSocialRefusesTheReservedDomain(t *testing.T) {
	e := newSocialEnv(t, "google")
	e.prof.sub, e.prof.email, e.prof.verified = uniq(t), "x-"+uuid.NewString()[:8]+"@uchm.com", true
	if rec := e.run(t, "google"); rec.Code != 400 || len(e.ident.made) != 0 {
		t.Errorf("reserved provider e-mail: want 400 and no account, got %d (made %d)", rec.Code, len(e.ident.made))
	}
}

// promote makes the registered account a moderador, the way the admins do it (database).
func (e *socialEnv) promote(t *testing.T, logtoID string) {
	t.Helper()
	if _, err := e.conn.Exec(`UPDATE users SET role = 'moderador' WHERE logto_id = $1`, logtoID); err != nil {
		t.Fatal(err)
	}
}

func TestModeradorCannotChangePasswordNorLinkProviders(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	e.promote(t, r.logtoID)

	rec := e.do("POST", "/me/password", r.token, fmt.Sprintf(`{"current_password":%q,"new_password":"BrandNew-Pass1"}`, r.password))
	if rec.Code != 403 {
		t.Errorf("change password: want 403, got %d %s", rec.Code, rec.Body)
	}
	if e.ident.pw[r.logtoID] == "BrandNew-Pass1" {
		t.Error("the password must not change")
	}
	if rec := e.do("POST", "/social/link/start", r.token, `{"provider":"google"}`); rec.Code != 403 {
		t.Errorf("link start: want 403, got %d %s", rec.Code, rec.Body)
	}
}

func TestModeradorCannotEnterThroughAProvider(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	e.promote(t, r.logtoID)
	sub := uniq(t)
	if _, err := e.conn.Exec(`INSERT INTO user_identities (logto_id, provider, provider_user_id) VALUES ($1, 'google', $2)`, r.logtoID, sub); err != nil {
		t.Fatal(err)
	}
	e.prof.sub, e.prof.email, e.prof.verified = sub, r.email, true
	if rec := e.run(t, "google"); rec.Code != 403 {
		t.Errorf("provider sign-in of a moderador: want 403, got %d %s", rec.Code, rec.Body)
	}
	e.conn.Exec(`DELETE FROM user_identities WHERE provider_user_id = $1`, sub)
}

func TestAdminAndPlayersKeepChangingPasswordFromSettings(t *testing.T) {
	e := newSocialEnv(t, "google")
	r := e.register(t)
	if _, err := e.conn.Exec(`UPDATE users SET role = 'admin' WHERE logto_id = $1`, r.logtoID); err != nil {
		t.Fatal(err)
	}
	rec := e.do("POST", "/me/password", r.token, fmt.Sprintf(`{"current_password":%q,"new_password":"BrandNew-Pass1"}`, r.password))
	if rec.Code != 200 {
		t.Errorf("admin change password: want 200, got %d %s", rec.Code, rec.Body)
	}
}
