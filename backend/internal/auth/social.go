package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
)

// Quick access with Google / GitHub (phase 13A).
//
// The backend runs the OAuth handshake itself: it sends the browser to the
// provider, trades the returned code for the user's profile, and decides which
// platform account that profile belongs to. Logto stays the identity store; a
// user who proved their identity to the provider gets a normal Logto session
// through a one-time token (logto.LoginOneTime), so tokens, refresh and
// suspension work exactly as for a password sign-in.
//
// Account rules:
//   - a provider account already linked signs in to its account;
//   - otherwise the provider's e-mail decides: an account created with e-mail +
//     password is NEVER linked automatically (the platform does not verify
//     those e-mails: pre-hijacking). The owner signs in with the password and
//     links the provider from Settings (StartLink / linkFromSettings), or files
//     a support report (package accessreports). Only an account that itself
//     came from a provider may gain a second provider, with a verified e-mail;
//   - no account with that e-mail: one is created, again only with a verified e-mail;
//   - an account without a nickname never gets a session: it receives a short
//     lived signed ticket and must pick a nickname first (see nickname.go).

const (
	stateTTL  = 10 * time.Minute
	ticketTTL = 10 * time.Minute
)

// Provider describes one OAuth 2.0 identity provider. The URLs are fields so the
// tests can point them at a fake server.
type Provider struct {
	Name         string
	ClientID     string
	ClientSecret string
	CallbackURL  string
	AuthURL      string
	TokenURL     string
	Scopes       string
	PKCE         bool
	// Profile reads the signed-in user's profile with the provider's access token.
	Profile func(ctx context.Context, p *Provider, cli *http.Client, accessToken string) (*SocialProfile, error)
	// APIBase lets the tests redirect the provider's API calls.
	APIBase string
}

// SocialProfile is what the platform needs from a provider.
type SocialProfile struct {
	ID            string // stable id at the provider
	Email         string
	EmailVerified bool
}

// SocialProviders builds the providers that have credentials configured.
func SocialProviders(cfg *config.Config) map[string]*Provider {
	out := map[string]*Provider{}
	cb := func(configured, name string) string {
		if configured != "" {
			return configured
		}
		return strings.TrimRight(cfg.FrontendURL, "/") + "/api/auth/" + name + "/callback"
	}
	if cfg.GoogleClientID != "" && cfg.GoogleClientSecret != "" {
		out["google"] = &Provider{
			Name: "google", ClientID: cfg.GoogleClientID, ClientSecret: cfg.GoogleClientSecret,
			CallbackURL: cb(cfg.GoogleCallbackURL, "google"),
			AuthURL:     "https://accounts.google.com/o/oauth2/v2/auth", TokenURL: "https://oauth2.googleapis.com/token",
			Scopes: "openid email profile", PKCE: true,
			APIBase: "https://openidconnect.googleapis.com", Profile: googleProfile,
		}
	}
	if cfg.GithubClientID != "" && cfg.GithubClientSecret != "" {
		out["github"] = &Provider{
			Name: "github", ClientID: cfg.GithubClientID, ClientSecret: cfg.GithubClientSecret,
			CallbackURL: cb(cfg.GithubCallbackURL, "github"),
			AuthURL:     "https://github.com/login/oauth/authorize", TokenURL: "https://github.com/login/oauth/access_token",
			Scopes:  "read:user user:email",
			APIBase: "https://api.github.com", Profile: githubProfile,
		}
	}
	return out
}

func getJSON(ctx context.Context, cli *http.Client, rawURL, token string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "ctf-platform")
	resp, err := cli.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %d", req.URL.Host, resp.StatusCode)
	}
	return json.Unmarshal(b, out)
}

func googleProfile(ctx context.Context, p *Provider, cli *http.Client, token string) (*SocialProfile, error) {
	var u struct {
		Sub           string `json:"sub"`
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
	}
	if err := getJSON(ctx, cli, p.APIBase+"/v1/userinfo", token, &u); err != nil {
		return nil, err
	}
	return &SocialProfile{ID: u.Sub, Email: u.Email, EmailVerified: u.EmailVerified}, nil
}

func githubProfile(ctx context.Context, p *Provider, cli *http.Client, token string) (*SocialProfile, error) {
	var u struct {
		ID int64 `json:"id"`
	}
	if err := getJSON(ctx, cli, p.APIBase+"/user", token, &u); err != nil {
		return nil, err
	}
	// The profile's own e-mail may be unverified or hidden: only the primary,
	// verified address from /user/emails is trusted.
	var emails []struct {
		Email    string `json:"email"`
		Primary  bool   `json:"primary"`
		Verified bool   `json:"verified"`
	}
	if err := getJSON(ctx, cli, p.APIBase+"/user/emails", token, &emails); err != nil {
		return nil, err
	}
	out := &SocialProfile{ID: fmt.Sprint(u.ID)}
	for _, e := range emails {
		if e.Primary {
			out.Email, out.EmailVerified = e.Email, e.Verified
		}
	}
	return out, nil
}

// SocialIdentity is the part of the identity provider (Logto) the social flow needs.
type SocialIdentity interface {
	FindUserByEmail(ctx context.Context, email string) (*logto.User, error)
	GetUser(ctx context.Context, id string) (*logto.User, error)
	CreateUser(ctx context.Context, email, password string) (string, error)
	LoginOneTime(ctx context.Context, email string) (*logto.Tokens, error)
}

// Social is the quick-access service.
type Social struct {
	svc       *Service
	db        *sqlx.DB
	ident     SocialIdentity
	providers map[string]*Provider
	key       []byte // signs the nickname tickets
	http      *http.Client
}

// NewSocial wires the quick access. `secret` signs the tickets (the Logto M2M
// secret is reused through a derivation, so no new secret has to be managed).
func NewSocial(svc *Service, db *sqlx.DB, ident SocialIdentity, providers map[string]*Provider, secret string) *Social {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("ctf-platform/social-ticket/v1"))
	return &Social{svc: svc, db: db, ident: ident, providers: providers, key: mac.Sum(nil),
		http: &http.Client{Timeout: 15 * time.Second}}
}

// Enabled lists the configured providers.
func (s *Social) Enabled() []string {
	out := []string{}
	for _, n := range []string{"google", "github"} {
		if s.providers[n] != nil {
			out = append(out, n)
		}
	}
	return out
}

func (s *Social) provider(name string) (*Provider, error) {
	p := s.providers[name]
	if p == nil {
		return nil, httpx.NotFound("Ese método de acceso no está disponible")
	}
	return p, nil
}

func randomToken(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// Start stores a one-time state and returns the provider's authorization URL
// and the state (the frontend also keeps it in a cookie, bound to the browser).
func (s *Social) Start(ctx context.Context, name string) (authorizeURL, state string, err error) {
	return s.start(ctx, name, "")
}

// StartLink is Start for a signed-in user who wants to LINK the provider to their account (Settings): the
// state remembers who, and the callback only links for that same user.
func (s *Social) StartLink(ctx context.Context, name, logtoID string) (authorizeURL, state string, err error) {
	return s.start(ctx, name, logtoID)
}

func (s *Social) start(ctx context.Context, name, link string) (authorizeURL, state string, err error) {
	p, err := s.provider(name)
	if err != nil {
		return "", "", err
	}
	_, _ = s.db.ExecContext(ctx, `DELETE FROM social_states WHERE created_at < now() - interval '1 hour'`)
	state, verifier := randomToken(24), randomToken(40)
	if _, err = s.db.ExecContext(ctx, `INSERT INTO social_states (state, provider, verifier, link_logto_id) VALUES ($1, $2, $3, NULLIF($4, ''))`, state, name, verifier, link); err != nil {
		return "", "", err
	}
	q := url.Values{
		"client_id": {p.ClientID}, "redirect_uri": {p.CallbackURL}, "response_type": {"code"},
		"scope": {p.Scopes}, "state": {state},
	}
	if p.PKCE {
		sum := sha256.Sum256([]byte(verifier))
		q.Set("code_challenge", base64.RawURLEncoding.EncodeToString(sum[:]))
		q.Set("code_challenge_method", "S256")
	}
	if name == "google" {
		q.Set("prompt", "select_account")
	}
	return p.AuthURL + "?" + q.Encode(), state, nil
}

// consumeState burns the state (single use) and returns its PKCE verifier and, for a "link from Settings"
// state, the Logto id of the user who started it.
func (s *Social) consumeState(ctx context.Context, name, state string) (verifier, link string, err error) {
	var row struct {
		Verifier string         `db:"verifier"`
		Link     sql.NullString `db:"link_logto_id"`
	}
	err = s.db.GetContext(ctx, &row,
		`DELETE FROM social_states WHERE state = $1 AND provider = $2 AND created_at > now() - $3::interval RETURNING verifier, link_logto_id`,
		state, name, fmt.Sprintf("%d seconds", int(stateTTL.Seconds())))
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", httpx.BadRequest("La solicitud de acceso caducó o no es válida. Inténtalo de nuevo.")
	}
	return row.Verifier, row.Link.String, err
}

// exchange trades the authorization code for the user's profile.
func (s *Social) exchange(ctx context.Context, p *Provider, code, verifier string) (*SocialProfile, error) {
	form := url.Values{
		"grant_type": {"authorization_code"}, "code": {code}, "redirect_uri": {p.CallbackURL},
		"client_id": {p.ClientID}, "client_secret": {p.ClientSecret},
	}
	if p.PKCE {
		form.Set("code_verifier", verifier)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	resp, err := s.http.Do(req)
	if err != nil {
		return nil, httpx.Internal("No se pudo contactar con el proveedor")
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var tok struct {
		AccessToken string `json:"access_token"`
		Error       string `json:"error"`
	}
	// GitHub answers 200 with {"error": ...} for a bad code.
	if json.Unmarshal(b, &tok) != nil || tok.AccessToken == "" {
		slog.Warn("social token exchange refused", "provider", p.Name, "status", resp.StatusCode, "error", tok.Error)
		return nil, httpx.BadRequest("El proveedor rechazó el acceso. Inténtalo de nuevo.")
	}
	prof, err := p.Profile(ctx, p, s.http, tok.AccessToken)
	if err != nil || prof.ID == "" {
		slog.Warn("social profile read failed", "provider", p.Name, "err", err)
		return nil, httpx.Internal("No se pudo leer tu perfil del proveedor")
	}
	prof.Email = strings.ToLower(strings.TrimSpace(prof.Email))
	return prof, nil
}

// SocialResult is the outcome of a callback: a session, or a ticket to pick a nickname.
type SocialResult struct {
	Tokens *logto.Tokens
	Ticket string // set instead of Tokens when a nickname is needed
	Linked string // set instead of Tokens when a provider was linked from Settings
}

// AccountExistsPrefix starts the message of the 409 that says "an account with this e-mail already exists
// and was created with a password": it is followed by the e-mail so the frontend can offer the support report.
const AccountExistsPrefix = "ACCOUNT_EXISTS_PASSWORD:"

// Callback finishes the handshake and resolves the platform account. `actor` is the Logto id of the signed-in
// caller ("" when there is no session): a "link from Settings" state is only honoured for that same user.
func (s *Social) Callback(ctx context.Context, name, code, state, actor string) (*SocialResult, error) {
	p, err := s.provider(name)
	if err != nil {
		return nil, err
	}
	verifier, link, err := s.consumeState(ctx, name, state)
	if err != nil {
		return nil, err
	}
	if link != "" && actor != link {
		return nil, httpx.Unauthorized("Inicia sesión de nuevo para vincular la cuenta.")
	}
	prof, err := s.exchange(ctx, p, code, verifier)
	if err != nil {
		return nil, err
	}
	if link != "" {
		if err := s.linkFromSettings(ctx, name, prof, link); err != nil {
			return nil, err
		}
		return &SocialResult{Linked: name}, nil
	}
	logtoID, err := s.resolveIdentity(ctx, name, prof)
	if err != nil {
		return nil, err
	}
	return s.finish(ctx, logtoID)
}

func (s *Social) linkedLogtoID(ctx context.Context, provider, sub string) (string, error) {
	var id string
	err := s.db.GetContext(ctx, &id, `SELECT logto_id FROM user_identities WHERE provider = $1 AND provider_user_id = $2`, provider, sub)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return id, err
}

func (s *Social) link(ctx context.Context, provider, sub, logtoID string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO user_identities (provider, provider_user_id, logto_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, provider, sub, logtoID)
	return err
}

// linkFromSettings attaches a provider account to the signed-in user. The proof of ownership is the password
// session they already hold, so the provider's e-mail does not need to match; but one provider account can
// belong to ONE user, and a user links one account per provider.
func (s *Social) linkFromSettings(ctx context.Context, provider string, prof *SocialProfile, logtoID string) error {
	if u, err := s.svc.userByLogtoID(ctx, logtoID); err != nil {
		return err
	} else if u != nil && isModerador(u.Role) {
		return errModeradorRestricted("vincular Google ni GitHub")
	}
	if id, err := s.linkedLogtoID(ctx, provider, prof.ID); err != nil {
		return err
	} else if id != "" {
		if id == logtoID {
			return nil
		}
		return httpx.Conflict("Esa cuenta del proveedor ya está vinculada a otro usuario.")
	}
	var has bool
	if err := s.db.GetContext(ctx, &has, `SELECT EXISTS (SELECT 1 FROM user_identities WHERE logto_id = $1 AND provider = $2)`, logtoID, provider); err != nil {
		return err
	}
	if has {
		return httpx.Conflict("Ya tienes una cuenta de este proveedor vinculada. Desvincúlala primero.")
	}
	return s.link(ctx, provider, prof.ID, logtoID)
}

// resolveIdentity applies the account rules above and returns the Logto id.
func (s *Social) resolveIdentity(ctx context.Context, provider string, prof *SocialProfile) (string, error) {
	if id, err := s.linkedLogtoID(ctx, provider, prof.ID); err != nil || id != "" {
		return id, err
	}
	if prof.Email == "" {
		return "", httpx.BadRequest("Tu proveedor no compartió un correo electrónico. Configúralo como público o regístrate con correo y contraseña.")
	}
	if IsStaffEmail(prof.Email) {
		return "", errReservedEmail()
	}
	existing, err := s.ident.FindUserByEmail(ctx, prof.Email)
	if err != nil {
		return "", err
	}
	if existing != nil {
		// Anti pre-hijacking: an account created with e-mail + password is NEVER linked automatically. The
		// platform does not verify those e-mails, so anyone could have registered somebody else's address. The
		// owner signs in with the password and links the provider from Settings. Only an account that itself
		// came from a provider (nobody knows its password) may be extended with a second provider, and only
		// when this provider vouches for the e-mail.
		known, err := passwordKnown(ctx, s.db, existing.ID)
		if err != nil {
			return "", err
		}
		if known || !prof.EmailVerified {
			return "", httpx.Conflict(AccountExistsPrefix + prof.Email)
		}
		if err := s.link(ctx, provider, prof.ID, existing.ID); err != nil {
			return "", err
		}
		return existing.ID, nil
	}
	if !prof.EmailVerified {
		return "", httpx.BadRequest("Tu proveedor no ha verificado tu correo electrónico, así que no podemos crear la cuenta con él.")
	}
	// No password the user knows: the account is only ever entered through the provider
	// (or through "forgot password" if they later want one).
	id, err := s.ident.CreateUser(ctx, prof.Email, randomToken(32)+"aA1!")
	if err != nil {
		return "", err
	}
	if err := markSocialOnly(ctx, s.db, id); err != nil {
		return "", err
	}
	if err := s.link(ctx, provider, prof.ID, id); err != nil {
		return "", err
	}
	return id, nil
}

// finish signs the account in, or hands out a nickname ticket when it has none.
func (s *Social) finish(ctx context.Context, logtoID string) (*SocialResult, error) {
	u, err := s.svc.userByLogtoID(ctx, logtoID)
	if err != nil {
		return nil, err
	}
	if u != nil && !u.IsActive {
		return nil, httpx.Forbidden("Tu cuenta está suspendida")
	}
	if u != nil && isModerador(u.Role) {
		return nil, errModeradorRestricted("entrar con Google ni GitHub")
	}
	if u == nil || u.Nickname == nil || strings.TrimSpace(*u.Nickname) == "" {
		return &SocialResult{Ticket: s.signTicket(logtoID)}, nil
	}
	ident, err := s.ident.GetUser(ctx, logtoID)
	if err != nil {
		return nil, err
	}
	if ident.PrimaryEmail == nil {
		return nil, httpx.BadRequest("La cuenta no tiene un correo asociado")
	}
	t, err := s.ident.LoginOneTime(ctx, *ident.PrimaryEmail)
	if err != nil {
		return nil, err
	}
	return &SocialResult{Tokens: t}, nil
}

// ----- nickname tickets -----

type ticketBody struct {
	Sub string `json:"sub"`
	Exp int64  `json:"exp"`
}

// signTicket returns "<payload>.<mac>": proof that this browser just proved who
// owns the account `logtoID`, valid for ticketTTL, good only for choosing a nickname.
func (s *Social) signTicket(logtoID string) string {
	return s.signTicketUntil(logtoID, time.Now().Add(ticketTTL))
}

func (s *Social) signTicketUntil(logtoID string, exp time.Time) string {
	b, _ := json.Marshal(ticketBody{Sub: logtoID, Exp: exp.Unix()})
	p := base64.RawURLEncoding.EncodeToString(b)
	mac := hmac.New(sha256.New, s.key)
	mac.Write([]byte(p))
	return p + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// parseTicket checks the signature and expiry and returns the Logto id.
func (s *Social) parseTicket(ticket string) (string, error) {
	bad := httpx.Unauthorized("Tu sesión de registro caducó. Vuelve a iniciar sesión.")
	p, sig, ok := strings.Cut(ticket, ".")
	if !ok {
		return "", bad
	}
	mac := hmac.New(sha256.New, s.key)
	mac.Write([]byte(p))
	want := mac.Sum(nil)
	got, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil || subtle.ConstantTimeCompare(got, want) != 1 {
		return "", bad
	}
	raw, err := base64.RawURLEncoding.DecodeString(p)
	var tb ticketBody
	if err != nil || json.Unmarshal(raw, &tb) != nil || tb.Sub == "" || time.Now().Unix() > tb.Exp {
		return "", bad
	}
	return tb.Sub, nil
}
