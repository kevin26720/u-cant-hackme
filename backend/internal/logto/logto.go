// Package logto talks to a self-hosted Logto instance, which is the source of
// truth for credentials. createUser uses the Management API; verifyCredentials
// drives Logto's Interaction API through a headless OIDC code+PKCE exchange.
package logto

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
)

const managementAPIResource = "https://default.logto.app/api"

type Service struct {
	endpoint, adminEndpoint     string
	publicHost, adminPublicHost string
	appID, appSecret            string
	m2mAppID, m2mAppSecret      string
	redirectURI                 string
	http                        *http.Client

	mu          sync.Mutex
	cachedToken string
	cachedUntil time.Time
}

func New(cfg *config.Config) *Service {
	return &Service{
		endpoint: cfg.LogtoEndpoint, adminEndpoint: cfg.LogtoAdminEndpoint,
		publicHost: cfg.LogtoPublicHost, adminPublicHost: cfg.LogtoAdminPublicHost,
		appID: cfg.LogtoAppID, appSecret: cfg.LogtoAppSecret,
		m2mAppID: cfg.LogtoM2MAppID, m2mAppSecret: cfg.LogtoM2MAppSecret,
		redirectURI: cfg.LogtoRedirectURI,
		http: &http.Client{
			Timeout: 30 * time.Second,
			// Every hop of the interaction is followed manually.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

type result struct {
	status  int
	headers http.Header
	body    string
}

type reqOpts struct {
	headers map[string]string
	body    string
	host    string // Host header override (Logto validates it against its ENDPOINT)
}

func (s *Service) do(ctx context.Context, method, rawURL string, o reqOpts) (*result, error) {
	var body io.Reader
	if o.body != "" {
		body = strings.NewReader(o.body)
	}
	req, err := http.NewRequestWithContext(ctx, method, rawURL, body)
	if err != nil {
		return nil, err
	}
	for k, v := range o.headers {
		req.Header.Set(k, v)
	}
	if o.host != "" {
		req.Host = o.host
	}
	resp, err := s.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return &result{status: resp.StatusCode, headers: resp.Header, body: string(b)}, nil
}

func basicAuth(id, secret string) string {
	return "Basic " + base64.StdEncoding.EncodeToString([]byte(id+":"+secret))
}

// cookieJar accumulates Set-Cookie values across every hop.
type cookieJar map[string]string

func (j cookieJar) absorb(r *result) {
	for _, raw := range r.headers.Values("Set-Cookie") {
		pair := strings.SplitN(raw, ";", 2)[0]
		if i := strings.Index(pair, "="); i > 0 {
			j[pair[:i]] = pair[i+1:]
		}
	}
}

func (j cookieJar) header() string {
	parts := make([]string, 0, len(j))
	for k, v := range j {
		parts = append(parts, k+"="+v)
	}
	return strings.Join(parts, "; ")
}

var nonUsername = regexp.MustCompile(`[^a-z0-9_]`)
var startsOK = regexp.MustCompile(`^[a-z_]`)

// Logto usernames only allow [A-Za-z_]\w*, so the e-mail is slugged.
func toUsername(email string) string {
	slug := nonUsername.ReplaceAllString(strings.ToLower(email), "_")
	if startsOK.MatchString(slug) {
		return slug
	}
	return "u_" + slug
}

func (s *Service) m2mToken(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cachedToken != "" && time.Now().Add(30*time.Second).Before(s.cachedUntil) {
		return s.cachedToken, nil
	}
	form := url.Values{"grant_type": {"client_credentials"}, "resource": {managementAPIResource}, "scope": {"all"}}
	res, err := s.do(ctx, http.MethodPost, s.adminEndpoint+"/oidc/token", reqOpts{
		headers: map[string]string{
			"Content-Type":  "application/x-www-form-urlencoded",
			"Authorization": basicAuth(s.m2mAppID, s.m2mAppSecret),
		},
		body: form.Encode(),
		host: s.adminPublicHost,
	})
	if err != nil {
		return "", err
	}
	if res.status != 200 {
		slog.Error("failed to get Logto M2M token", "status", res.status, "body", res.body)
		return "", httpx.Internal("Logto M2M authentication failed")
	}
	var data struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if err := json.Unmarshal([]byte(res.body), &data); err != nil {
		return "", err
	}
	s.cachedToken = data.AccessToken
	s.cachedUntil = time.Now().Add(time.Duration(data.ExpiresIn) * time.Second)
	return data.AccessToken, nil
}

// CreateUser creates the identity in Logto and returns its id.
func (s *Service) CreateUser(ctx context.Context, email, password string) (string, error) {
	token, err := s.m2mToken(ctx)
	if err != nil {
		return "", err
	}
	payload, _ := json.Marshal(map[string]string{
		"username": toUsername(email), "password": password, "primaryEmail": email,
	})
	res, err := s.do(ctx, http.MethodPost, s.endpoint+"/api/users", reqOpts{
		headers: map[string]string{"Content-Type": "application/json", "Authorization": "Bearer " + token},
		body:    string(payload),
		host:    s.publicHost,
	})
	if err != nil {
		return "", err
	}
	if res.status != 200 {
		if res.status == 422 {
			return "", httpx.Conflict("Email already registered")
		}
		slog.Error("Logto user creation failed", "status", res.status, "body", res.body)
		return "", httpx.Internal("Could not create identity in Logto")
	}
	var data struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(res.body), &data); err != nil {
		return "", err
	}
	return data.ID, nil
}

func randB64(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func invalid(res *result) error {
	body := res.body
	if len(body) > 300 {
		body = body[:300]
	}
	slog.Warn("Logto sign-in rejected", "status", res.status, "body", body)
	return httpx.Unauthorized("Invalid credentials")
}

// VerifyCredentials runs the OIDC authorization-code + PKCE flow headlessly and
// returns Logto's `sub`. Bad credentials yield a 401.
func (s *Service) VerifyCredentials(ctx context.Context, email, password string) (string, error) {
	username := toUsername(email)
	verifier := randB64(32)
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])
	stateBytes := make([]byte, 16)
	_, _ = rand.Read(stateBytes)
	jar := cookieJar{}

	authParams := url.Values{
		"client_id": {s.appID}, "redirect_uri": {s.redirectURI}, "response_type": {"code"},
		"scope": {"openid profile"}, "code_challenge": {challenge}, "code_challenge_method": {"S256"},
		"state": {hex.EncodeToString(stateBytes)}, "prompt": {"login"},
	}
	authRes, err := s.do(ctx, http.MethodGet, s.endpoint+"/oidc/auth?"+authParams.Encode(), reqOpts{host: s.publicHost})
	if err != nil {
		return "", err
	}
	jar.absorb(authRes)
	if len(jar) == 0 {
		slog.Error("Logto did not start an interaction session", "status", authRes.status)
		return "", httpx.Unauthorized("Invalid credentials")
	}

	idPayload, _ := json.Marshal(map[string]any{
		"event": "SignIn", "identifier": map[string]string{"username": username, "password": password},
	})
	idRes, err := s.do(ctx, http.MethodPut, s.endpoint+"/api/interaction", reqOpts{
		headers: map[string]string{"Content-Type": "application/json", "Cookie": jar.header()},
		body:    string(idPayload), host: s.publicHost,
	})
	if err != nil {
		return "", err
	}
	jar.absorb(idRes)
	if idRes.status != 204 {
		return "", invalid(idRes)
	}

	subRes, err := s.do(ctx, http.MethodPost, s.endpoint+"/api/interaction/submit", reqOpts{
		headers: map[string]string{"Cookie": jar.header()}, host: s.publicHost,
	})
	if err != nil {
		return "", err
	}
	jar.absorb(subRes)
	if subRes.status < 200 || subRes.status >= 300 {
		return "", invalid(subRes)
	}
	var sub struct {
		RedirectTo string `json:"redirectTo"`
	}
	if err := json.Unmarshal([]byte(subRes.body), &sub); err != nil {
		return "", httpx.Unauthorized("Invalid credentials")
	}

	code, err := s.followResumeChain(ctx, sub.RedirectTo, jar)
	if err != nil {
		return "", err
	}
	if code == "" {
		return "", httpx.Unauthorized("Invalid credentials")
	}

	form := url.Values{
		"grant_type": {"authorization_code"}, "code": {code},
		"redirect_uri": {s.redirectURI}, "code_verifier": {verifier},
	}
	tokRes, err := s.do(ctx, http.MethodPost, s.endpoint+"/oidc/token", reqOpts{
		headers: map[string]string{
			"Content-Type":  "application/x-www-form-urlencoded",
			"Authorization": basicAuth(s.appID, s.appSecret),
		},
		body: form.Encode(), host: s.publicHost,
	})
	if err != nil {
		return "", err
	}
	if tokRes.status != 200 {
		return "", invalid(tokRes)
	}
	var tokens struct {
		IDToken string `json:"id_token"`
	}
	if err := json.Unmarshal([]byte(tokRes.body), &tokens); err != nil || tokens.IDToken == "" {
		slog.Error("Logto token response had no id_token")
		return "", httpx.Unauthorized("Invalid credentials")
	}
	parts := strings.Split(tokens.IDToken, ".")
	if len(parts) < 2 {
		return "", httpx.Unauthorized("Invalid credentials")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", httpx.Unauthorized("Invalid credentials")
	}
	var claims struct {
		Sub string `json:"sub"`
	}
	if err := json.Unmarshal(raw, &claims); err != nil {
		return "", httpx.Unauthorized("Invalid credentials")
	}
	return claims.Sub, nil
}

// followResumeChain walks oidc-provider's redirect chain until our redirect_uri
// (returning the code) or /consent (which needs one explicit POST).
func (s *Service) followResumeChain(ctx context.Context, start string, jar cookieJar) (string, error) {
	next := start
	for hop := 0; hop < 5; hop++ {
		target, err := url.Parse(next)
		if err != nil {
			return "", nil
		}
		path := target.Path
		if target.RawQuery != "" {
			path += "?" + target.RawQuery
		}
		res, err := s.do(ctx, http.MethodGet, s.endpoint+path, reqOpts{
			headers: map[string]string{"Cookie": jar.header()}, host: s.publicHost,
		})
		if err != nil {
			return "", err
		}
		jar.absorb(res)
		loc := res.headers.Get("Location")
		if loc == "" {
			return "", nil
		}
		if strings.HasPrefix(loc, s.redirectURI) {
			u, err := url.Parse(loc)
			if err != nil {
				return "", nil
			}
			return u.Query().Get("code"), nil
		}
		if strings.HasPrefix(loc, "/consent") {
			cRes, err := s.do(ctx, http.MethodPost, s.endpoint+"/api/interaction/consent", reqOpts{
				headers: map[string]string{"Content-Type": "application/json", "Cookie": jar.header()},
				body:    "{}", host: s.publicHost,
			})
			if err != nil {
				return "", err
			}
			jar.absorb(cRes)
			if cRes.status != 200 {
				return "", nil
			}
			var c struct {
				RedirectTo string `json:"redirectTo"`
			}
			if json.Unmarshal([]byte(cRes.body), &c) != nil {
				return "", nil
			}
			next = c.RedirectTo
			continue
		}
		if strings.HasPrefix(loc, "http") {
			next = loc
		} else {
			next = s.endpoint + loc
		}
	}
	return "", nil
}
