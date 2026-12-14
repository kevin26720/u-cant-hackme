package auth

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
)

// MessageResponse is a plain {message} body.
type MessageResponse struct {
	Message string `json:"message"`
}

// Credentials is what the login screens need from the identity provider.
// *logto.Service implements it.
type Credentials interface {
	Login(ctx context.Context, identifier, password string) (*logto.Tokens, error)
	Refresh(ctx context.Context, refreshToken string) (*logto.Tokens, error)
	Revoke(ctx context.Context, refreshToken string)
	CreateUser(ctx context.Context, email, password string) (string, error)
}

type Handler struct {
	svc   *Service
	creds Credentials
	// Wrong passwords are throttled per account; registrations per address.
	loginLimit    *attemptLimiter
	registerLimit *attemptLimiter
}

func NewHandler(svc *Service, creds Credentials) *Handler {
	return &Handler{
		svc: svc, creds: creds,
		loginLimit:    newAttemptLimiter(10*time.Minute, 8),
		registerLimit: newAttemptLimiter(time.Hour, 10),
	}
}

// Routes mounts the /auth endpoints. The platform's own screens call login,
// register, refresh and logout; the backend talks to Logto on their behalf and
// every other route only ever sees the resulting access token.
func (h *Handler) Routes(r chi.Router) {
	r.Post("/login", httpx.H(h.login))
	r.Post("/register", httpx.H(h.register))
	r.Post("/refresh", httpx.H(h.refresh))
	r.Post("/logout", httpx.H(h.logout))
	r.With(h.svc.Required).Get("/me", httpx.H(h.me))
	r.With(h.svc.Required).Patch("/me/settings", httpx.H(h.settings))
}

// LoginRequest is the body of POST /auth/login.
type LoginRequest struct {
	// Correo electrónico o nombre de usuario
	Identifier string `json:"identifier" validate:"required,max=254"`
	Password   string `json:"password" validate:"required,max=256"`
}

// RegisterRequest is the body of POST /auth/register.
type RegisterRequest struct {
	Email    string `json:"email" validate:"required,email,max=254"`
	Password string `json:"password" validate:"required,min=8,max=256"`
	// Public display name: 3-20 characters, ASCII letters, digits, "_" and "-".
	Nickname string `json:"nickname" validate:"required,min=3,max=20"`
}

// nicknamePattern is the allowed shape of a nickname (see RegisterRequest).
// ASCII only on purpose: letters from other alphabets that look identical to
// Latin ones (homoglyphs) would let someone pose as another player.
var nicknamePattern = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

// RefreshRequest is the body of POST /auth/refresh and POST /auth/logout.
type RefreshRequest struct {
	RefreshToken string `json:"refresh_token" validate:"required,max=4096"`
}

// SessionResponse is returned after a sign-in, registration or refresh.
type SessionResponse struct {
	AccessToken  string   `json:"access_token"`
	RefreshToken string   `json:"refresh_token,omitempty"`
	ExpiresIn    int      `json:"expires_in"`
	User         *Profile `json:"user,omitempty"`
}

// session builds the response for a fresh token set. The access token goes
// through the normal verification path, which also provisions the local user
// the first time they appear.
func (h *Handler) session(r *http.Request, t *logto.Tokens, withUser bool) (*SessionResponse, error) {
	out := &SessionResponse{AccessToken: t.AccessToken, RefreshToken: t.RefreshToken, ExpiresIn: t.ExpiresIn}
	if !withUser {
		return out, nil
	}
	u, err := h.svc.Authenticate(r.Context(), t.AccessToken)
	if err != nil {
		return nil, err
	}
	if out.User, err = h.svc.Profile(r.Context(), u.ID); err != nil {
		return nil, err
	}
	return out, nil
}

// login godoc
//
//	@Summary		Iniciar sesión con correo (o usuario) y contraseña
//	@Description	El backend inicia la sesión en Logto en nombre del usuario (sin redirecciones) y devuelve los tokens. El frontend los guarda en cookies HttpOnly.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		LoginRequest	true	"Credenciales"
//	@Success		200		{object}	SessionResponse
//	@Failure		401		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/login [post]
func (h *Handler) login(w http.ResponseWriter, r *http.Request) error {
	var in LoginRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Identifier = strings.TrimSpace(in.Identifier)
	if !h.loginLimit.allow(in.Identifier) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	tokens, err := h.creds.Login(r.Context(), in.Identifier, in.Password)
	if err != nil {
		return err
	}
	h.loginLimit.reset(in.Identifier)
	res, err := h.session(r, tokens, true)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// register godoc
//
//	@Summary		Crear una cuenta e iniciar sesión
//	@Description	Crea la identidad en Logto (Management API) y deja al usuario con la sesión iniciada.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		RegisterRequest	true	"Datos de la cuenta"
//	@Success		201		{object}	SessionResponse
//	@Failure		409		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/register [post]
func (h *Handler) register(w http.ResponseWriter, r *http.Request) error {
	var in RegisterRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	in.Email = strings.TrimSpace(in.Email)
	if !h.registerLimit.allow(r.RemoteAddr) || !h.registerLimit.allow(in.Email) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	// Validate the nickname and make sure it is free BEFORE creating the Logto
	// identity, so a rejected nickname never leaves an orphan account behind.
	nickname := strings.TrimSpace(in.Nickname)
	if len([]rune(nickname)) < 3 || !nicknamePattern.MatchString(nickname) {
		return httpx.BadRequest("El nickname solo admite letras (sin tildes), números, guion y guion bajo (3 a 20 caracteres)")
	}
	if taken, err := h.svc.NicknameTaken(r.Context(), nickname); err != nil {
		return err
	} else if taken {
		return httpx.Conflict("Ese nickname ya está en uso")
	}
	if _, err := h.creds.CreateUser(r.Context(), in.Email, in.Password); err != nil {
		return err
	}
	tokens, err := h.creds.Login(r.Context(), in.Email, in.Password)
	if err != nil {
		return err
	}
	res, err := h.session(r, tokens, true)
	if err != nil {
		return err
	}
	if err := h.svc.SetNickname(r.Context(), res.User.ID, nickname); err != nil {
		return err
	}
	res.User.Nickname = &nickname
	return httpx.Created(w, res)
}

// refresh godoc
//
//	@Summary	Renovar el token de acceso con el refresh token
//	@Tags		Auth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		RefreshRequest	true	"Refresh token"
//	@Success	200		{object}	SessionResponse
//	@Failure	401		{object}	httpx.ErrorBody
//	@Router		/auth/refresh [post]
func (h *Handler) refresh(w http.ResponseWriter, r *http.Request) error {
	var in RefreshRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	tokens, err := h.creds.Refresh(r.Context(), in.RefreshToken)
	if err != nil {
		return err
	}
	res, err := h.session(r, tokens, false)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// logout godoc
//
//	@Summary	Cerrar sesión (revoca el refresh token en Logto)
//	@Tags		Auth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		RefreshRequest	true	"Refresh token"
//	@Success	200		{object}	MessageResponse
//	@Router		/auth/logout [post]
func (h *Handler) logout(w http.ResponseWriter, r *http.Request) error {
	var in RefreshRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	h.creds.Revoke(r.Context(), in.RefreshToken)
	return httpx.OK(w, MessageResponse{Message: "Sesión cerrada"})
}

// me godoc
//
//	@Summary	Obtener el perfil del usuario autenticado (token de acceso de Logto)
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

// settings godoc
//
//	@Summary	Guardar los ajustes del usuario autenticado ("menos animaciones")
//	@Tags		Auth
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		SettingsRequest	true	"Ajustes (reduce_motion obligatorio)"
//	@Success	200		{object}	Profile
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	401		{object}	httpx.ErrorBody
//	@Router		/auth/me/settings [patch]
func (h *Handler) settings(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in SettingsRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.ReduceMotion == nil {
		return &httpx.Error{Status: http.StatusBadRequest, Message: []string{"reduce_motion is required"}}
	}
	p, err := h.svc.UpdateSettings(r.Context(), u.ID, in)
	if err != nil {
		return err
	}
	return httpx.OK(w, p)
}
