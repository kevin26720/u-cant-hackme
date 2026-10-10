package auth

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/go-chi/chi/v5"
	"golang.org/x/oauth2"
	githubOAuth "golang.org/x/oauth2/github"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
)

// MessageResponse is a plain {message} body.
type MessageResponse struct {
	Message string `json:"message"`
}

type Handler struct {
	svc     *Service
	cfg     *config.Config
	oauth   *oauth2.Config
	oauthOn bool
	http    *http.Client
}

func NewHandler(svc *Service, cfg *config.Config) *Handler {
	on := cfg.GithubClientID != "" && cfg.GithubClientSecret != ""
	if !on {
		slog.Warn("GitHub OAuth is not configured: missing GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET")
	}
	return &Handler{
		svc: svc, cfg: cfg, oauthOn: on,
		oauth: &oauth2.Config{
			ClientID: cfg.GithubClientID, ClientSecret: cfg.GithubClientSecret,
			RedirectURL: cfg.GithubCallbackURL, Scopes: []string{"user:email"},
			Endpoint: githubOAuth.Endpoint,
		},
		http: &http.Client{Timeout: 15 * time.Second},
	}
}

// Routes mounts the /auth endpoints.
func (h *Handler) Routes(r chi.Router) {
	r.Post("/register", httpx.H(h.register))
	r.Post("/login", httpx.H(h.login))
	r.Get("/github", httpx.H(h.githubLogin))
	r.Get("/github/callback", httpx.H(h.githubCallback))
	r.With(h.svc.Required).Get("/me", httpx.H(h.me))
}

// register godoc
//
//	@Summary	Registrar un nuevo usuario
//	@Tags		Auth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		RegisterRequest	true	"Credenciales"
//	@Success	201		{object}	MessageResponse
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	409		{object}	httpx.ErrorBody
//	@Router		/auth/register [post]
func (h *Handler) register(w http.ResponseWriter, r *http.Request) error {
	var req RegisterRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	if err := h.svc.Register(r.Context(), req); err != nil {
		return err
	}
	return httpx.Created(w, MessageResponse{Message: "Registration successful"})
}

// login godoc
//
//	@Summary	Iniciar sesión y obtener un JWT
//	@Tags		Auth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		LoginRequest	true	"Credenciales"
//	@Success	201		{object}	AuthResponse
//	@Failure	401		{object}	httpx.ErrorBody
//	@Router		/auth/login [post]
func (h *Handler) login(w http.ResponseWriter, r *http.Request) error {
	var req LoginRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	res, err := h.svc.Login(r.Context(), req)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

func randomState() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// githubLogin godoc
//
//	@Summary	Iniciar el flujo OAuth con GitHub (redirige a GitHub)
//	@Tags		Auth
//	@Success	302
//	@Router		/auth/github [get]
func (h *Handler) githubLogin(w http.ResponseWriter, r *http.Request) error {
	if !h.oauthOn {
		return httpx.Unauthorized("GitHub OAuth is not configured on this server")
	}
	state := randomState()
	http.SetCookie(w, &http.Cookie{
		Name: "gh_oauth_state", Value: state, Path: "/", MaxAge: 600,
		HttpOnly: true, SameSite: http.SameSiteLaxMode,
	})
	http.Redirect(w, r, h.oauth.AuthCodeURL(state), http.StatusFound)
	return nil
}

type ghUser struct {
	ID    int64  `json:"id"`
	Login string `json:"login"`
	Email string `json:"email"`
}

type ghEmail struct {
	Email    string `json:"email"`
	Primary  bool   `json:"primary"`
	Verified bool   `json:"verified"`
}

func (h *Handler) ghGet(ctx context.Context, token, path string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com"+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := h.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return json.NewDecoder(resp.Body).Decode(dst)
}

// githubCallback godoc
//
//	@Summary	Callback OAuth de GitHub; redirige al frontend con el token
//	@Tags		Auth
//	@Param		code	query	string	true	"Código OAuth"
//	@Param		state	query	string	true	"Estado anti-CSRF"
//	@Success	302
//	@Router		/auth/github/callback [get]
func (h *Handler) githubCallback(w http.ResponseWriter, r *http.Request) error {
	if !h.oauthOn {
		return httpx.Unauthorized("GitHub OAuth is not configured on this server")
	}
	cookie, err := r.Cookie("gh_oauth_state")
	if err != nil || cookie.Value == "" || cookie.Value != r.URL.Query().Get("state") {
		return httpx.Unauthorized("Invalid OAuth state")
	}
	tok, err := h.oauth.Exchange(r.Context(), r.URL.Query().Get("code"))
	if err != nil {
		return httpx.Unauthorized("GitHub authentication failed")
	}
	var gu ghUser
	if err := h.ghGet(r.Context(), tok.AccessToken, "/user", &gu); err != nil || gu.ID == 0 {
		return httpx.Unauthorized("GitHub authentication failed")
	}
	email := gu.Email
	if email == "" {
		var emails []ghEmail
		if err := h.ghGet(r.Context(), tok.AccessToken, "/user/emails", &emails); err == nil {
			for _, e := range emails {
				if e.Primary && e.Verified {
					email = e.Email
					break
				}
			}
			if email == "" && len(emails) > 0 {
				email = emails[0].Email
			}
		}
	}
	if email == "" {
		slog.Warn("GitHub profile has no email", "id", gu.ID)
		return httpx.Unauthorized("GitHub account must expose an email to sign in")
	}
	var username *string
	if gu.Login != "" {
		username = &gu.Login
	}
	user, err := h.svc.LoginWithGithub(r.Context(), GithubProfile{
		GithubID: itoa(gu.ID), Email: email, Username: username,
	})
	if err != nil {
		return err
	}
	res, err := h.svc.OAuthResponse(r.Context(), user.ID)
	if err != nil {
		return err
	}
	redirect, err := url.Parse(h.cfg.FrontendURL)
	if err != nil {
		return httpx.Internal("Invalid FRONTEND_URL")
	}
	redirect.Path = "/login"
	q := redirect.Query()
	q.Set("github_token", res.AccessToken)
	q.Set("github_user_id", res.User.ID)
	q.Set("github_email", res.User.Email)
	q.Set("github_role", res.User.Role)
	q.Set("redirect", "/labs")
	redirect.RawQuery = q.Encode()
	http.SetCookie(w, &http.Cookie{Name: "gh_oauth_state", Value: "", Path: "/", MaxAge: -1})
	http.Redirect(w, r, redirect.String(), http.StatusFound)
	return nil
}

// me godoc
//
//	@Summary	Obtener el perfil del usuario autenticado
//	@Tags		Auth
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	Profile
//	@Failure	401	{object}	httpx.ErrorBody
//	@Router		/auth/me [get]
func (h *Handler) me(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	p, err := h.svc.Profile(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, p)
}
