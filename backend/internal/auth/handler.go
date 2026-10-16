package auth

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

// MessageResponse is a plain {message} body.
type MessageResponse struct {
	Message string `json:"message"`
}

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the /auth endpoints. Sign-in and sign-up live in Logto.
func (h *Handler) Routes(r chi.Router) {
	r.With(h.svc.Required).Get("/me", httpx.H(h.me))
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
