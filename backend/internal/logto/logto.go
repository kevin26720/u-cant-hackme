// Package logto talks to a self-hosted Logto instance: the Management API
// (machine-to-machine) to create and read identities, and, in login.go, the
// server-side sign-in flow behind the platform's own login screens. The backend
// only verifies the access tokens Logto issues (see package oidc).
package logto

import (
	"context"
	"encoding/base64"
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
	endpoint, publicHost   string
	m2mAppID, m2mAppSecret string
	apiResource            string // API resource the platform's own access tokens are issued for
	http                   *http.Client

	mu          sync.Mutex
	cachedToken string
	cachedUntil time.Time
	loginApp    string // id of the Logto application the login flow runs as (see login.go)
}

func New(cfg *config.Config) *Service {
	return &Service{
		endpoint: cfg.LogtoEndpoint, publicHost: cfg.LogtoPublicHost,
		m2mAppID: cfg.LogtoM2MAppID, m2mAppSecret: cfg.LogtoM2MAppSecret,
		apiResource: cfg.LogtoAPIResource,
		http:        &http.Client{Timeout: 30 * time.Second},
	}
}

type result struct {
	status int
	body   string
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
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return &result{status: resp.StatusCode, body: string(b)}, nil
}

func basicAuth(id, secret string) string {
	return "Basic " + base64.StdEncoding.EncodeToString([]byte(id+":"+secret))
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
	if s.m2mAppID == "" || s.m2mAppSecret == "" {
		return "", httpx.Internal("Logto M2M credentials are not configured")
	}
	form := url.Values{"grant_type": {"client_credentials"}, "resource": {managementAPIResource}, "scope": {"all"}}
	// The M2M app lives in the default tenant (created from the console), so
	// its token endpoint is the main one, not the admin tenant's.
	res, err := s.do(ctx, http.MethodPost, s.endpoint+"/oidc/token", reqOpts{
		headers: map[string]string{
			"Content-Type":  "application/x-www-form-urlencoded",
			"Authorization": basicAuth(s.m2mAppID, s.m2mAppSecret),
		},
		body: form.Encode(),
		host: s.publicHost,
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

// User is the subset of a Logto user the backend needs.
type User struct {
	ID           string  `json:"id"`
	PrimaryEmail *string `json:"primaryEmail"`
	Username     *string `json:"username"`
}

// GetUser fetches a user by its Logto id (the token's `sub`).
func (s *Service) GetUser(ctx context.Context, id string) (*User, error) {
	token, err := s.m2mToken(ctx)
	if err != nil {
		return nil, err
	}
	res, err := s.do(ctx, http.MethodGet, s.endpoint+"/api/users/"+url.PathEscape(id), reqOpts{
		headers: map[string]string{"Authorization": "Bearer " + token},
		host:    s.publicHost,
	})
	if err != nil {
		return nil, err
	}
	switch res.status {
	case 200:
	case 404:
		slog.Warn("Logto has no user for this token subject", "sub", id)
		return nil, httpx.Unauthorized("Unauthorized")
	default:
		slog.Error("Logto user lookup failed", "status", res.status, "body", res.body)
		return nil, httpx.Internal("Could not read identity from Logto")
	}
	var u User
	if err := json.Unmarshal([]byte(res.body), &u); err != nil {
		return nil, err
	}
	return &u, nil
}

// FindUserByEmail returns the identity whose primary e-mail is `email`
// (case-insensitive, exact match), or nil when there is none.
func (s *Service) FindUserByEmail(ctx context.Context, email string) (*User, error) {
	email = strings.TrimSpace(email)
	if email == "" {
		return nil, nil
	}
	token, err := s.m2mToken(ctx)
	if err != nil {
		return nil, err
	}
	q := url.Values{"search.primaryEmail": {email}, "mode.primaryEmail": {"exact"}, "page_size": {"5"}}
	res, err := s.do(ctx, http.MethodGet, s.endpoint+"/api/users?"+q.Encode(), reqOpts{
		headers: map[string]string{"Authorization": "Bearer " + token},
		host:    s.publicHost,
	})
	if err != nil {
		return nil, err
	}
	if res.status != 200 {
		slog.Error("Logto user search failed", "status", res.status, "body", res.body)
		return nil, httpx.Internal("Could not read identity from Logto")
	}
	var users []User
	if err := json.Unmarshal([]byte(res.body), &users); err != nil {
		return nil, err
	}
	for i := range users {
		if users[i].PrimaryEmail != nil && strings.EqualFold(*users[i].PrimaryEmail, email) {
			return &users[i], nil
		}
	}
	return nil, nil
}
