package logto

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"ctf-platform/backend/internal/httpx"
)

// The platform has its own login and registration screens, so the browser is
// never sent to Logto. The backend signs the user in on its behalf, server to
// server, by driving Logto's Experience API exactly as Logto's own sign-in page
// does, then trades the resulting authorization code (PKCE) for tokens. The
// user's password goes only to this backend, over the same connection that
// already carries their API calls, and is forwarded to Logto, never stored.

const (
	loginAppName = "ctf-platform-login"
	// Never contacted: the flow below reads the authorization code from the
	// redirect Logto answers with instead of following it.
	loginRedirectURI = "http://localhost/ctf-platform-login/callback"
)

// Tokens are what a successful sign-in or refresh returns.
type Tokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token,omitempty"`
	ExpiresIn    int    `json:"expires_in"`
}

// ErrInvalidCredentials is returned for a wrong identifier/password pair.
var ErrInvalidCredentials = httpx.Unauthorized("Credenciales inválidas")

// session is one server-side browsing session with Logto: a minimal cookie
// jar (name=value only, so Secure/Domain attributes cannot get in the way when
// Logto's public URL is https and ours is plain http inside the network).
type session struct {
	s       *Service
	cookies map[string]string
}

type reply struct {
	status   int
	body     []byte
	location string
}

func (ss *session) do(ctx context.Context, method, path string, headers map[string]string, body string) (*reply, error) {
	var rd io.Reader
	if body != "" {
		rd = strings.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, ss.s.endpoint+path, rd)
	if err != nil {
		return nil, err
	}
	req.Host = ss.s.publicHost // Logto validates the Host against its ENDPOINT
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	if len(ss.cookies) > 0 {
		parts := make([]string, 0, len(ss.cookies))
		for k, v := range ss.cookies {
			parts = append(parts, k+"="+v)
		}
		req.Header.Set("Cookie", strings.Join(parts, "; "))
	}
	cli := &http.Client{
		Timeout:       30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	resp, err := cli.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	for _, c := range resp.Cookies() {
		if c.MaxAge < 0 || c.Value == "" {
			delete(ss.cookies, c.Name)
		} else {
			ss.cookies[c.Name] = c.Value
		}
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return &reply{status: resp.StatusCode, body: b, location: resp.Header.Get("Location")}, nil
}

func (ss *session) postJSON(ctx context.Context, path string, payload any) (*reply, error) {
	b, _ := json.Marshal(payload)
	return ss.do(ctx, http.MethodPost, path, map[string]string{"Content-Type": "application/json"}, string(b))
}

// internalPath turns a URL Logto built from its public ENDPOINT into the
// path+query we can request through the internal address.
func internalPath(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	return u.RequestURI()
}

func randomB64(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// loginAppID returns the id of the Logto application the login flow runs as,
// creating it the first time (SPA = public client, PKCE, no secret to keep).
func (s *Service) loginAppID(ctx context.Context) (string, error) {
	s.mu.Lock()
	id := s.loginApp
	s.mu.Unlock()
	if id != "" {
		return id, nil
	}
	token, err := s.m2mToken(ctx)
	if err != nil {
		return "", err
	}
	auth := map[string]string{"Authorization": "Bearer " + token}
	res, err := s.do(ctx, http.MethodGet, s.endpoint+"/api/applications", reqOpts{headers: auth, host: s.publicHost})
	if err != nil {
		return "", err
	}
	if res.status == 200 {
		var apps []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if json.Unmarshal([]byte(res.body), &apps) == nil {
			for _, a := range apps {
				if a.Name == loginAppName {
					id = a.ID
				}
			}
		}
	}
	if id == "" {
		payload, _ := json.Marshal(map[string]any{
			"name": loginAppName, "type": "SPA",
			"description":        "Inicio de sesión propio de la plataforma (lo usa el backend; no editar)",
			"oidcClientMetadata": map[string]any{"redirectUris": []string{loginRedirectURI}, "postLogoutRedirectUris": []string{}},
		})
		h := map[string]string{"Authorization": "Bearer " + token, "Content-Type": "application/json"}
		res, err = s.do(ctx, http.MethodPost, s.endpoint+"/api/applications", reqOpts{headers: h, body: string(payload), host: s.publicHost})
		if err != nil {
			return "", err
		}
		var app struct {
			ID string `json:"id"`
		}
		if res.status != 200 || json.Unmarshal([]byte(res.body), &app) != nil || app.ID == "" {
			slog.Error("could not create the Logto login application", "status", res.status, "body", res.body)
			return "", httpx.Internal("No se pudo preparar el inicio de sesión")
		}
		id = app.ID
		slog.Info("created Logto login application", "name", loginAppName, "id", id)
	}
	s.mu.Lock()
	s.loginApp = id
	s.mu.Unlock()
	return id, nil
}

// verifyFn proves who the user is inside an open sign-in interaction and
// returns the id of the verification record Logto should identify them with.
type verifyFn func(ctx context.Context, ss *session) (string, error)

// Login signs the user in with an e-mail address or a username and returns
// Logto tokens for the platform's API resource.
func (s *Service) Login(ctx context.Context, identifier, password string) (*Tokens, error) {
	return s.signIn(ctx, func(ctx context.Context, ss *session) (string, error) {
		idType := "username"
		if strings.Contains(identifier, "@") {
			idType = "email"
		}
		r, err := ss.postJSON(ctx, "/api/experience/verification/password", map[string]any{
			"identifier": map[string]string{"type": idType, "value": identifier}, "password": password,
		})
		if err != nil {
			return "", err
		}
		if r.status == http.StatusUnprocessableEntity || r.status == http.StatusBadRequest || r.status == http.StatusUnauthorized {
			return "", ErrInvalidCredentials
		}
		var ver struct {
			VerificationID string `json:"verificationId"`
		}
		if r.status >= 300 || json.Unmarshal(r.body, &ver) != nil || ver.VerificationID == "" {
			return "", loginFailure(r, nil, "verify password")
		}
		return ver.VerificationID, nil
	})
}

// LoginOneTime signs in the account that owns `email` WITHOUT its password:
// the backend mints a one-time token for it through the Management API and
// redeems it in the sign-in interaction. It is how a user whose identity was
// already proven by Google or GitHub gets a full Logto session (access and
// refresh tokens). Only call it after that proof; the token lives 60 seconds.
func (s *Service) LoginOneTime(ctx context.Context, email string) (*Tokens, error) {
	email = strings.TrimSpace(email)
	if email == "" {
		return nil, httpx.BadRequest("La cuenta no tiene un correo asociado")
	}
	m2m, err := s.m2mToken(ctx)
	if err != nil {
		return nil, err
	}
	payload, _ := json.Marshal(map[string]any{"email": email, "expiresIn": 60})
	res, err := s.do(ctx, http.MethodPost, s.endpoint+"/api/one-time-tokens", reqOpts{
		headers: map[string]string{"Content-Type": "application/json", "Authorization": "Bearer " + m2m},
		body:    string(payload), host: s.publicHost,
	})
	if err != nil {
		return nil, err
	}
	var ott struct {
		Token string `json:"token"`
	}
	if res.status < 200 || res.status > 299 || json.Unmarshal([]byte(res.body), &ott) != nil || ott.Token == "" {
		slog.Error("could not mint a Logto one-time token", "status", res.status, "body", res.body)
		return nil, httpx.Internal("No se pudo completar el inicio de sesión")
	}
	return s.signIn(ctx, func(ctx context.Context, ss *session) (string, error) {
		r, err := ss.postJSON(ctx, "/api/experience/verification/one-time-token/verify", map[string]any{
			"identifier": map[string]string{"type": "email", "value": email}, "token": ott.Token,
		})
		if err != nil {
			return "", err
		}
		var ver struct {
			VerificationID string `json:"verificationId"`
		}
		if r.status >= 300 || json.Unmarshal(r.body, &ver) != nil || ver.VerificationID == "" {
			return "", loginFailure(r, nil, "verify one-time token")
		}
		return ver.VerificationID, nil
	})
}

// signIn runs the sign-in interaction around `verify` and trades the resulting
// authorization code (PKCE) for tokens.
func (s *Service) signIn(ctx context.Context, verify verifyFn) (*Tokens, error) {
	appID, err := s.loginAppID(ctx)
	if err != nil {
		return nil, err
	}
	verifier := randomB64(48)
	sum := sha256.Sum256([]byte(verifier))
	ss := &session{s: s, cookies: map[string]string{}}

	// 1. Open an authorization request; Logto answers with the interaction cookies we carry from now on.
	q := url.Values{
		"client_id": {appID}, "redirect_uri": {loginRedirectURI}, "response_type": {"code"},
		"scope": {"openid offline_access"}, "prompt": {"consent"}, "state": {randomB64(12)},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}, "code_challenge_method": {"S256"},
	}
	if s.apiResource != "" {
		q.Set("resource", s.apiResource)
	}
	if r, err := ss.do(ctx, http.MethodGet, "/oidc/auth?"+q.Encode(), nil, ""); err != nil {
		return nil, err
	} else if r.status != http.StatusSeeOther && r.status != http.StatusFound {
		slog.Error("Logto rejected the authorization request", "status", r.status, "body", string(r.body))
		return nil, httpx.Internal("No se pudo iniciar el inicio de sesión")
	}

	// 2. Sign-in interaction: identify with the password.
	if r, err := ss.do(ctx, http.MethodPut, "/api/experience", map[string]string{"Content-Type": "application/json"}, `{"interactionEvent":"SignIn"}`); err != nil || r.status >= 300 {
		return nil, loginFailure(r, err, "start interaction")
	}
	verificationID, err := verify(ctx, ss)
	if err != nil {
		return nil, err
	}
	r, err := ss.postJSON(ctx, "/api/experience/identification", map[string]string{"verificationId": verificationID})
	if err != nil {
		return nil, err
	} else if r.status == http.StatusForbidden {
		return nil, httpx.Forbidden("Tu cuenta está suspendida")
	} else if r.status >= 300 {
		return nil, ErrInvalidCredentials
	}
	if r, err = ss.do(ctx, http.MethodPost, "/api/experience/submit", map[string]string{"Content-Type": "application/json"}, ""); err != nil || r.status >= 300 {
		return nil, loginFailure(r, err, "submit")
	}

	// 3. Back to the authorization endpoint, consent, and the code in the final redirect.
	next, err := redirectTo(r)
	if err != nil {
		return nil, err
	}
	if r, err = ss.do(ctx, http.MethodGet, next, nil, ""); err != nil {
		return nil, err
	}
	if !strings.Contains(r.location, "code=") {
		if r, err = ss.postJSON(ctx, "/api/interaction/consent", map[string]any{}); err != nil || r.status >= 300 {
			return nil, loginFailure(r, err, "consent")
		}
		if next, err = redirectTo(r); err != nil {
			return nil, err
		}
		if r, err = ss.do(ctx, http.MethodGet, next, nil, ""); err != nil {
			return nil, err
		}
	}
	u, err := url.Parse(r.location)
	code := ""
	if err == nil {
		code = u.Query().Get("code")
	}
	if code == "" {
		slog.Error("Logto login ended without an authorization code", "location", r.location)
		return nil, httpx.Internal("No se pudo completar el inicio de sesión")
	}

	// 4. Code → tokens.
	form := url.Values{
		"grant_type": {"authorization_code"}, "client_id": {appID}, "code": {code},
		"redirect_uri": {loginRedirectURI}, "code_verifier": {verifier},
	}
	if s.apiResource != "" {
		form.Set("resource", s.apiResource)
	}
	return s.tokenRequest(ctx, form)
}

// Refresh trades a refresh token for fresh tokens (Logto rotates the refresh token).
func (s *Service) Refresh(ctx context.Context, refreshToken string) (*Tokens, error) {
	appID, err := s.loginAppID(ctx)
	if err != nil {
		return nil, err
	}
	form := url.Values{"grant_type": {"refresh_token"}, "client_id": {appID}, "refresh_token": {refreshToken}}
	if s.apiResource != "" {
		form.Set("resource", s.apiResource)
	}
	return s.tokenRequest(ctx, form)
}

// Revoke invalidates a refresh token at Logto (sign-out). Best effort.
func (s *Service) Revoke(ctx context.Context, refreshToken string) {
	appID, err := s.loginAppID(ctx)
	if err != nil || refreshToken == "" {
		return
	}
	form := url.Values{"client_id": {appID}, "token": {refreshToken}, "token_type_hint": {"refresh_token"}}
	_, _ = s.do(ctx, http.MethodPost, s.endpoint+"/oidc/token/revocation", reqOpts{
		headers: map[string]string{"Content-Type": "application/x-www-form-urlencoded"}, body: form.Encode(), host: s.publicHost,
	})
}

func (s *Service) tokenRequest(ctx context.Context, form url.Values) (*Tokens, error) {
	res, err := s.do(ctx, http.MethodPost, s.endpoint+"/oidc/token", reqOpts{
		headers: map[string]string{"Content-Type": "application/x-www-form-urlencoded"}, body: form.Encode(), host: s.publicHost,
	})
	if err != nil {
		return nil, err
	}
	var t Tokens
	if res.status != 200 || json.Unmarshal([]byte(res.body), &t) != nil || t.AccessToken == "" {
		if res.status == http.StatusBadRequest || res.status == http.StatusUnauthorized {
			return nil, httpx.Unauthorized("Sesión expirada")
		}
		slog.Error("Logto token request failed", "status", res.status, "body", res.body)
		return nil, httpx.Internal("No se pudo completar el inicio de sesión")
	}
	return &t, nil
}

func redirectTo(r *reply) (string, error) {
	var body struct {
		RedirectTo string `json:"redirectTo"`
	}
	if r == nil || json.Unmarshal(r.body, &body) != nil || body.RedirectTo == "" {
		return "", httpx.Internal("No se pudo completar el inicio de sesión")
	}
	return internalPath(body.RedirectTo), nil
}

func loginFailure(r *reply, err error, step string) error {
	if err != nil {
		return err
	}
	status, body := 0, ""
	if r != nil {
		status, body = r.status, string(r.body)
	}
	slog.Error("Logto login step failed", "step", step, "status", status, "body", body)
	return httpx.Internal("No se pudo completar el inicio de sesión")
}
