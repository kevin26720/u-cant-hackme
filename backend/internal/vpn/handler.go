package vpn

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

type Handler struct {
	svc  *Service
	auth func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth}
}

func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth)
	r.Get("/config", httpx.H(h.config))
	r.Post("/generate", httpx.H(h.generate))
	r.Get("/status", httpx.H(h.status))
}

// config godoc
//
//	@Summary		Descargar la configuración .ovpn del usuario
//	@Description	Perfil OpenVPN con CA, certificado y llave del usuario. Al conectarte recibes la ruta 172.20.0.0/16 (redes de los labs); el tráfico hacia la red interna de la plataforma está bloqueado. Requiere haber ejecutado `POST /vpn/generate`.
//	@Tags		VPN
//	@Security	BearerAuth
//	@Produce	application/x-openvpn-profile
//	@Success	200	{file}		binary
//	@Failure	500	{object}	httpx.ErrorBody
//	@Router		/vpn/config [get]
func (h *Handler) config(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	ovpn, err := h.svc.OvpnConfig(u.ID)
	if err != nil {
		slog.Error("failed to get VPN config", "user", u.ID, "err", err)
		return httpx.Internal("VPN configuration not available. Make sure your certificate has been generated.")
	}
	short := u.ID
	if len(short) > 8 {
		short = short[:8]
	}
	w.Header().Set("Content-Type", "application/x-openvpn-profile")
	w.Header().Set("Content-Disposition", `attachment; filename="ctf-`+short+`.ovpn"`)
	_, _ = w.Write([]byte(ovpn))
	return nil
}

// generate godoc
//
//	@Summary		Generar el certificado de cliente VPN del usuario
//	@Description	Idempotente. Se ejecuta automáticamente al registrarse; úsalo para reintentar si falló.
//	@Tags		VPN
//	@Security	BearerAuth
//	@Produce	json
//	@Success	201	{object}	map[string]string
//	@Failure	500	{object}	httpx.ErrorBody
//	@Router		/vpn/generate [post]
func (h *Handler) generate(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.GenerateClientCert(r.Context(), u.ID); err != nil {
		slog.Error("failed to generate cert", "user", u.ID, "err", err)
		return httpx.Internal("Failed to generate VPN certificate. The VPN server may not be running.")
	}
	if h.svc.orphaned != nil && h.svc.orphaned(r.Context(), u.ID) {
		slog.Warn("VPN cert issued for a deleted or disabled user: revoking it", "user", u.ID)
		h.svc.RevokeCert(context.WithoutCancel(r.Context()), u.ID)
		return httpx.Internal("VPN certificate not available for this account.")
	}
	return httpx.Created(w, map[string]string{"message": "VPN certificate generated successfully"})
}

// status godoc
//
//	@Summary		Estado de la VPN
//	@Description	Indica si el servicio VPN está disponible y si el usuario tiene un túnel activo (con la IP que le asignó el servidor). Los laboratorios con contenedor solo se pueden iniciar y alcanzar con el túnel activo.
//	@Tags		VPN
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	StatusResponse
//	@Router		/vpn/status [get]
func (h *Handler) status(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res := StatusResponse{Available: h.svc.IsAvailable(r.Context())}
	if sess, ok := h.svc.ActiveSession(r.Context(), u.ID); ok {
		res.Connected = true
		res.TunnelIP = &sess.TunnelIP
	}
	return httpx.OK(w, res)
}

type StatusResponse struct {
	Available bool    `json:"available"`
	Connected bool    `json:"connected"`
	TunnelIP  *string `json:"tunnel_ip"`
}
