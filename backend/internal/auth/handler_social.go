package auth

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"strings"
	"time"

	"ctf-platform/backend/internal/httpx"
)

// WithSocial enables quick access (Google / GitHub) and the nickname onboarding.
func (h *Handler) WithSocial(s *Social) *Handler {
	h.social = s
	h.socialLimit = newAttemptLimiter(10*time.Minute, 40)
	h.completeLimit = newAttemptLimiter(10*time.Minute, 20)
	h.availLimit = newAttemptLimiter(time.Minute, 40)
	return h
}

func (h *Handler) socialRoutes(r chi.Router) {
	r.Get("/social/providers", httpx.H(h.socialProviders))
	r.Post("/social/start", httpx.H(h.socialStart))
	r.Post("/social/callback", httpx.H(h.socialCallback))
	r.With(h.svc.Required).Post("/social/link/start", httpx.H(h.socialLinkStart))
	r.Post("/nickname/complete", httpx.H(h.nicknameComplete))
	r.Get("/nickname/available", httpx.H(h.nicknameAvailable))
}

// ProvidersResponse lists the quick-access providers that are configured.
type ProvidersResponse struct {
	Providers []string `json:"providers"`
}

// SocialStartRequest is the body of POST /auth/social/start.
type SocialStartRequest struct {
	Provider string `json:"provider" validate:"required,max=20"`
}

// SocialStartResponse tells the frontend where to send the browser.
type SocialStartResponse struct {
	AuthorizeURL string `json:"authorize_url"`
	State        string `json:"state"`
}

// SocialCallbackRequest is the body of POST /auth/social/callback.
type SocialCallbackRequest struct {
	Provider string `json:"provider" validate:"required,max=20"`
	Code     string `json:"code" validate:"required,max=2048"`
	State    string `json:"state" validate:"required,max=128"`
}

// NeedsNicknameResponse is returned instead of a session when the account has no nickname yet.
type NeedsNicknameResponse struct {
	Status string `json:"status"` // always "needs_nickname"
	// Short-lived signed ticket: lets this browser pick the nickname and nothing else.
	Ticket string `json:"ticket"`
}

// NicknameCompleteRequest is the body of POST /auth/nickname/complete.
type NicknameCompleteRequest struct {
	Ticket   string `json:"ticket" validate:"required,max=1024"`
	Nickname string `json:"nickname" validate:"required,max=64"`
}

// NicknameRequest is the body of PUT /auth/me/nickname.
type NicknameRequest struct {
	Nickname string `json:"nickname" validate:"required,max=64"`
}

// NicknameAvailability is the answer of GET /auth/nickname/available.
type NicknameAvailability struct {
	Available bool   `json:"available"`
	Message   string `json:"message,omitempty"`
}

// LinkedResponse is returned instead of a session when a provider was linked from Settings.
type LinkedResponse struct {
	Status   string `json:"status"` // always "linked"
	Provider string `json:"provider"`
}

// socialLinkStart godoc
//
//	@Summary		Empezar a vincular Google/GitHub desde Ajustes
//	@Description	Como /auth/social/start pero para un usuario con sesión: el estado recuerda quién vincula, y el callback solo vincula para ese mismo usuario.
//	@Tags			Auth
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		SocialStartRequest	true	"Proveedor (google | github)"
//	@Success		200		{object}	SocialStartResponse
//	@Failure		404		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/social/link/start [post]
func (h *Handler) socialLinkStart(w http.ResponseWriter, r *http.Request) error {
	s, err := h.needSocial()
	if err != nil {
		return err
	}
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if isModerador(u.Role) {
		return errModeradorRestricted("vincular Google ni GitHub")
	}
	var in SocialStartRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !h.socialLimit.allow(r.RemoteAddr) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	lid, err := h.svc.logtoIDOf(r.Context(), u.ID)
	if err != nil {
		return err
	}
	url, state, err := s.StartLink(r.Context(), in.Provider, lid)
	if err != nil {
		return err
	}
	return httpx.OK(w, SocialStartResponse{AuthorizeURL: url, State: state})
}

func (h *Handler) needSocial() (*Social, error) {
	if h.social == nil {
		return nil, httpx.NotFound("Not found")
	}
	return h.social, nil
}

func (h *Handler) needsNickname(ticket string) NeedsNicknameResponse {
	return NeedsNicknameResponse{Status: "needs_nickname", Ticket: ticket}
}

// socialProviders godoc
//
//	@Summary	Proveedores de acceso rápido configurados (Google, GitHub)
//	@Tags		Auth
//	@Produce	json
//	@Success	200	{object}	ProvidersResponse
//	@Router		/auth/social/providers [get]
func (h *Handler) socialProviders(w http.ResponseWriter, r *http.Request) error {
	if h.social == nil {
		return httpx.OK(w, ProvidersResponse{Providers: []string{}})
	}
	return httpx.OK(w, ProvidersResponse{Providers: h.social.Enabled()})
}

// socialStart godoc
//
//	@Summary		Iniciar el acceso rápido con un proveedor
//	@Description	Guarda un estado de un solo uso (CSRF + PKCE) y devuelve la URL del proveedor a la que el frontend redirige el navegador.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		SocialStartRequest	true	"Proveedor (google | github)"
//	@Success		200		{object}	SocialStartResponse
//	@Failure		404		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/social/start [post]
func (h *Handler) socialStart(w http.ResponseWriter, r *http.Request) error {
	s, err := h.needSocial()
	if err != nil {
		return err
	}
	var in SocialStartRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !h.socialLimit.allow(r.RemoteAddr) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	u, state, err := s.Start(r.Context(), in.Provider)
	if err != nil {
		return err
	}
	return httpx.OK(w, SocialStartResponse{AuthorizeURL: u, State: state})
}

// socialCallback godoc
//
//	@Summary		Terminar el acceso rápido (código del proveedor)
//	@Description	Intercambia el código por el perfil del proveedor y resuelve la cuenta: enlaza por correo SOLO si el proveedor lo verificó, crea la cuenta si no existe, y si la cuenta aún no tiene nickname devuelve un ticket (status needs_nickname) en lugar de la sesión.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		SocialCallbackRequest	true	"Código y estado devueltos por el proveedor"
//	@Success		200		{object}	SessionResponse
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		403		{object}	httpx.ErrorBody
//	@Failure		409		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/social/callback [post]
func (h *Handler) socialCallback(w http.ResponseWriter, r *http.Request) error {
	s, err := h.needSocial()
	if err != nil {
		return err
	}
	var in SocialCallbackRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !h.socialLimit.allow(r.RemoteAddr) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	// A session is optional here: only the "link from Settings" states need it (and check it).
	actor := ""
	if bearer := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "); bearer != "" && bearer != r.Header.Get("Authorization") {
		if u, aerr := h.svc.Authenticate(r.Context(), bearer); aerr == nil {
			actor, _ = h.svc.logtoIDOf(r.Context(), u.ID)
		}
	}
	res, err := s.Callback(r.Context(), in.Provider, in.Code, in.State, actor)
	if err != nil {
		return err
	}
	if res.Linked != "" {
		return httpx.OK(w, LinkedResponse{Status: "linked", Provider: res.Linked})
	}
	if res.Ticket != "" {
		return httpx.OK(w, h.needsNickname(res.Ticket))
	}
	out, err := h.session(r, res.Tokens, true)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// nicknameComplete godoc
//
//	@Summary		Elegir el nickname obligatorio y entrar
//	@Description	Con el ticket de acceso rápido (o de un inicio de sesión de una cuenta antigua sin nickname) valida y guarda el nickname y, solo entonces, entrega la sesión.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		NicknameCompleteRequest	true	"Ticket y nickname"
//	@Success		200		{object}	SessionResponse
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		401		{object}	httpx.ErrorBody
//	@Failure		409		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/nickname/complete [post]
func (h *Handler) nicknameComplete(w http.ResponseWriter, r *http.Request) error {
	s, err := h.needSocial()
	if err != nil {
		return err
	}
	var in NicknameCompleteRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !h.completeLimit.allow(r.RemoteAddr) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	logtoID, err := s.parseTicket(in.Ticket)
	if err != nil {
		return err
	}
	nickname := strings.TrimSpace(in.Nickname)
	if err := checkNickname(nickname); err != nil {
		return err
	}
	local, err := h.svc.userByLogtoID(r.Context(), logtoID)
	if err != nil {
		return err
	}
	if local != nil {
		if !local.IsActive {
			return httpx.Forbidden("Tu cuenta está suspendida")
		}
		if local.Nickname != nil && strings.TrimSpace(*local.Nickname) != "" {
			// The ticket has done its job; it cannot be used to change a nickname.
			return httpx.Conflict("Tu cuenta ya tiene un nickname")
		}
	}
	if taken, err := h.svc.NicknameTaken(r.Context(), nickname); err != nil {
		return err
	} else if taken {
		return httpx.Conflict("Ese nickname ya está en uso")
	}
	ident, err := s.ident.GetUser(r.Context(), logtoID)
	if err != nil {
		return err
	}
	if ident.PrimaryEmail == nil {
		return httpx.BadRequest("La cuenta no tiene un correo asociado")
	}
	tokens, err := s.ident.LoginOneTime(r.Context(), *ident.PrimaryEmail)
	if err != nil {
		return err
	}
	out, err := h.session(r, tokens, true)
	if err != nil {
		return err
	}
	if err := h.svc.SetNickname(r.Context(), out.User.ID, nickname); err != nil {
		h.creds.Revoke(r.Context(), tokens.RefreshToken)
		return err
	}
	out.User.Nickname = &nickname
	return httpx.OK(w, out)
}

// nicknameAvailable godoc
//
//	@Summary	Comprobar si un nickname es válido y está libre
//	@Tags		Auth
//	@Produce	json
//	@Param		nickname	query		string	true	"Nickname a comprobar"
//	@Success	200			{object}	NicknameAvailability
//	@Failure	429			{object}	httpx.ErrorBody
//	@Router		/auth/nickname/available [get]
func (h *Handler) nicknameAvailable(w http.ResponseWriter, r *http.Request) error {
	if h.availLimit != nil && !h.availLimit.allow(r.RemoteAddr) {
		return httpx.TooManyRequests("Demasiadas comprobaciones. Espera un momento.")
	}
	nickname := strings.TrimSpace(r.URL.Query().Get("nickname"))
	if err := checkNickname(nickname); err != nil {
		var he *httpx.Error
		msg := "Nickname no válido"
		if e, ok := err.(*httpx.Error); ok {
			he = e
			msg, _ = he.Message.(string)
		}
		return httpx.OK(w, NicknameAvailability{Available: false, Message: msg})
	}
	taken, err := h.svc.NicknameTaken(r.Context(), nickname)
	if err != nil {
		return err
	}
	if taken {
		return httpx.OK(w, NicknameAvailability{Available: false, Message: "Ese nickname ya está en uso"})
	}
	return httpx.OK(w, NicknameAvailability{Available: true})
}

// setMyNickname godoc
//
//	@Summary		Elegir el nickname de la cuenta con sesión abierta
//	@Description	Solo para cuentas que todavía no tienen nickname (cuentas antiguas con la sesión ya iniciada). Una vez fijado no se puede cambiar por aquí.
//	@Tags			Auth
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		NicknameRequest	true	"Nickname"
//	@Success		200		{object}	Profile
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		409		{object}	httpx.ErrorBody
//	@Router			/auth/me/nickname [put]
func (h *Handler) setMyNickname(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in NicknameRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	nickname := strings.TrimSpace(in.Nickname)
	if err := checkNickname(nickname); err != nil {
		return err
	}
	cur, err := h.svc.Profile(r.Context(), u.ID)
	if err != nil {
		return err
	}
	if cur.Nickname != nil && strings.TrimSpace(*cur.Nickname) != "" {
		return httpx.Conflict("Tu cuenta ya tiene un nickname")
	}
	if taken, err := h.svc.NicknameTaken(r.Context(), nickname); err != nil {
		return err
	} else if taken {
		return httpx.Conflict("Ese nickname ya está en uso")
	}
	if err := h.svc.SetNickname(r.Context(), u.ID, nickname); err != nil {
		return err
	}
	p, err := h.svc.Profile(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, p)
}
