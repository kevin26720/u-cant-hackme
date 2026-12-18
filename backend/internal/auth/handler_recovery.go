package auth

import (
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

// WithRecovery enables the e-mail-less password recovery, the password change and the recovery codes.
func (h *Handler) WithRecovery(r *Recovery) *Handler {
	h.recovery = r
	h.resetIPLimit = newAttemptLimiter(15*time.Minute, 20)
	h.resetMailLimit = newAttemptLimiter(15*time.Minute, 6)
	h.pwLimit = newAttemptLimiter(10*time.Minute, 8)
	return h
}

// Mount lets another package add public routes under /auth (the login-problem reports) without importing this one.
func (h *Handler) Mount(fn func(chi.Router)) *Handler {
	h.mounts = append(h.mounts, fn)
	return h
}

func (h *Handler) recoveryRoutes(r chi.Router) {
	r.Post("/forgot-password/reset", httpx.H(h.resetPassword))
	r.With(h.svc.Required).Post("/me/password", httpx.H(h.changePassword))
	r.With(h.svc.Required).Post("/me/recovery-code", httpx.H(h.regenerateCode))
}

// ResetPasswordRequest is the body of POST /auth/forgot-password/reset.
type ResetPasswordRequest struct {
	Email        string `json:"email" validate:"required,email,max=254"`
	RecoveryCode string `json:"recovery_code" validate:"required,max=64"`
	NewPassword  string `json:"new_password" validate:"required,min=8,max=256"`
}

// ResetPasswordResponse carries the NEW recovery code (the one just used no longer works).
type ResetPasswordResponse struct {
	Message string `json:"message"`
	// Empty only if it could not be stored: generate one from Settings after signing in.
	RecoveryCode string `json:"recovery_code"`
}

// ChangePasswordRequest is the body of POST /auth/me/password.
type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password" validate:"required,max=256"`
	NewPassword     string `json:"new_password" validate:"required,min=8,max=256"`
}

// RegenerateCodeRequest is the body of POST /auth/me/recovery-code.
type RegenerateCodeRequest struct {
	Password string `json:"password" validate:"required,max=256"`
}

// RecoveryCodeResponse returns a freshly issued recovery code (shown once).
type RecoveryCodeResponse struct {
	RecoveryCode string `json:"recovery_code"`
}

func (h *Handler) needRecovery() (*Recovery, error) {
	if h.recovery == nil {
		return nil, httpx.NotFound("Not found")
	}
	return h.recovery, nil
}

// resetPassword godoc
//
//	@Summary		Restablecer la contraseña con el código de recuperación (sin correo)
//	@Description	Con el correo de la cuenta y su código de recuperación de un solo uso fija una contraseña nueva, cierra todas las sesiones y devuelve un código NUEVO. Todo fallo (correo desconocido, código incorrecto, cuenta de administrador o de Google/GitHub) devuelve el mismo mensaje, para no revelar quién está registrado.
//	@Tags			Auth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		ResetPasswordRequest	true	"Correo, código y contraseña nueva"
//	@Success		200		{object}	ResetPasswordResponse
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/forgot-password/reset [post]
func (h *Handler) resetPassword(w http.ResponseWriter, r *http.Request) error {
	rec, err := h.needRecovery()
	if err != nil {
		return err
	}
	var in ResetPasswordRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !h.resetIPLimit.allow(r.RemoteAddr) || !h.resetMailLimit.allow(email) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	code, err := rec.Reset(r.Context(), email, in.RecoveryCode, in.NewPassword)
	if err != nil {
		return err
	}
	h.resetMailLimit.reset(email)
	return httpx.OK(w, ResetPasswordResponse{Message: "Contraseña actualizada. Inicia sesión con la nueva.", RecoveryCode: code})
}

// changePassword godoc
//
//	@Summary		Cambiar la contraseña con la sesión abierta
//	@Description	Pide la contraseña actual, fija la nueva, cierra todas las demás sesiones y devuelve una sesión nueva (el frontend reemplaza sus cookies).
//	@Tags			Auth
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		ChangePasswordRequest	true	"Contraseña actual y nueva"
//	@Success		200		{object}	SessionResponse
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/me/password [post]
func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) error {
	rec, err := h.needRecovery()
	if err != nil {
		return err
	}
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in ChangePasswordRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !h.pwLimit.allow("pw:" + u.ID) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	email, err := rec.ChangePassword(r.Context(), u.ID, in.CurrentPassword, in.NewPassword)
	if err != nil {
		return err
	}
	h.pwLimit.reset("pw:" + u.ID)
	tokens, err := h.creds.Login(r.Context(), email, in.NewPassword)
	if err != nil {
		return err
	}
	out, err := h.session(r, tokens, true)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// regenerateCode godoc
//
//	@Summary		Generar un código de recuperación nuevo
//	@Description	Pide la contraseña, emite un código nuevo (se muestra una sola vez) y deja de valer el anterior. Las cuentas de administrador no usan código.
//	@Tags			Auth
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		RegenerateCodeRequest	true	"Contraseña actual"
//	@Success		200		{object}	RecoveryCodeResponse
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		403		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/auth/me/recovery-code [post]
func (h *Handler) regenerateCode(w http.ResponseWriter, r *http.Request) error {
	rec, err := h.needRecovery()
	if err != nil {
		return err
	}
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in RegenerateCodeRequest
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if !h.pwLimit.allow("code:" + u.ID) {
		return httpx.TooManyRequests("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.")
	}
	code, err := rec.Regenerate(r.Context(), u.ID, in.Password)
	if err != nil {
		return err
	}
	h.pwLimit.reset("code:" + u.ID)
	return httpx.OK(w, RecoveryCodeResponse{RecoveryCode: code})
}
