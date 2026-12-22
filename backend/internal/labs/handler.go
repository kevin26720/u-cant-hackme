package labs

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// swag resolves doc-comment types through this reference.
var _ models.LabTemplateView

func jsonUnmarshal(b []byte, v any) error { return json.Unmarshal(b, v) }

type StartRequest struct {
	TemplateID string `json:"templateId" validate:"required,uuid" example:"7d1c0b1e-0000-0000-0000-000000000000"`
}

type OpenCrateRequest struct {
	Type string `json:"type" validate:"omitempty,oneof=common special" enums:"common,special" example:"common"`
}

type Handler struct {
	svc  *Service
	auth func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth}
}

func (h *Handler) Routes(r chi.Router) {
	r.Get("/templates", httpx.H(h.templates))
	r.With(h.auth).Get("/templates/unlocks", httpx.H(h.unlocks))
	r.Get("/templates/{id}", httpx.H(h.template))
	r.With(h.auth).Get("/templates/{id}/artifacts/{index}", httpx.H(h.artifact))
	r.With(h.auth).Get("/templates/{id}/hints", httpx.H(h.hints))
	r.With(h.auth).Post("/templates/{id}/hints/next", httpx.H(h.nextHint))
	r.With(h.auth).Get("/templates/{id}/solution", httpx.H(h.solution))
	r.With(h.auth).Get("/crates/status", httpx.H(h.crateStatus))
	r.With(h.auth).Post("/crates/open", httpx.H(h.openCrate))
	r.With(h.auth).Post("/crates/redeem", httpx.H(h.redeemCrate))
	r.With(h.auth).Post("/start", httpx.H(h.start))
	r.With(h.auth).Get("/active", httpx.H(h.active))
	r.With(h.auth).Post("/stop/{id}", httpx.H(h.stop))
	r.With(h.auth).Post("/heartbeat", httpx.H(h.heartbeat))
	r.With(h.auth).Get("/{id}/logs", httpx.H(h.logs))
}

// templates godoc
//
//	@Summary	Listar plantillas de laboratorio activas (público)
//	@Tags		Labs
//	@Produce	json
//	@Success	200	{array}	models.LabTemplateView
//	@Router		/labs/templates [get]
func (h *Handler) templates(w http.ResponseWriter, r *http.Request) error {
	t, err := h.svc.Templates(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

// unlocks godoc
//
//	@Summary	Listar plantillas con su estado de desbloqueo para el usuario
//	@Tags		Labs
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	TemplateUnlock
//	@Router		/labs/templates/unlocks [get]
func (h *Handler) unlocks(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	t, err := h.svc.TemplatesWithUnlocks(r.Context(), u.ID, u.Role)
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

// template godoc
//
//	@Summary	Obtener una plantilla por ID (público)
//	@Tags		Labs
//	@Produce	json
//	@Param		id	path		string	true	"ID de la plantilla"
//	@Success	200	{object}	models.LabTemplateView
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/labs/templates/{id} [get]
func (h *Handler) template(w http.ResponseWriter, r *http.Request) error {
	t, err := h.svc.Template(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

// artifact godoc
//
//	@Summary	Descargar un artefacto de la plantilla por índice
//	@Tags		Labs
//	@Security	BearerAuth
//	@Produce	octet-stream
//	@Param		id		path		string	true	"ID de la plantilla"
//	@Param		index	path		int		true	"Índice del archivo en el manifiesto"
//	@Description	Solo si el reto está desbloqueado para el usuario (Fase 8H); si no, 403.
//	@Success	200		{file}		binary
//	@Failure	403		{object}	httpx.ErrorBody
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/labs/templates/{id}/artifacts/{index} [get]
func (h *Handler) artifact(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	idx, err := strconv.Atoi(chi.URLParam(r, "index"))
	if err != nil {
		return httpx.NotFound("Archivo del reto no encontrado")
	}
	a, err := h.svc.Artifact(r.Context(), u.ID, u.Role, chi.URLParam(r, "id"), idx)
	if err != nil {
		return err
	}
	ct := a.ContentType
	if ct == "" {
		ct = "application/octet-stream"
	}
	name := a.Name
	if i := strings.LastIndex(name, "/"); i >= 0 {
		name = name[i+1:]
	}
	if name == "" {
		name = "challenge-file"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Length", strconv.Itoa(len(a.Data)))
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(name)))
	_, _ = w.Write(a.Data)
	return nil
}

// crateStatus godoc
//
//	@Summary	Estado de los cofres (crates) del usuario
//	@Tags		Labs
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	CrateStatus
//	@Router		/labs/crates/status [get]
func (h *Handler) crateStatus(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	s, err := h.svc.CrateStatus(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, s)
}

// openCrate godoc
//
//	@Summary	Abrir un cofre sin abrir (común por defecto): el servidor sortea un cosmético o un reto extra
//	@Tags		Labs
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		OpenCrateRequest	false	"Tipo de caja"
//	@Success	201		{object}	OpenCrateResponse
//	@Failure	400		{object}	httpx.ErrorBody
//	@Router		/labs/crates/open [post]
func (h *Handler) openCrate(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req OpenCrateRequest
	if r.ContentLength != 0 {
		if err := httpx.Decode(r, &req); err != nil {
			return err
		}
	}
	res, err := h.svc.OpenCrate(r.Context(), u.ID, req.Type)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// redeemCrate godoc
//
//	@Summary	Canjear puntos por un cofre (común 300 pts, especial 500 pts)
//	@Tags		Labs
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		OpenCrateRequest	true	"Tipo de cofre"
//	@Success	201		{object}	CrateStatus
//	@Failure	400		{object}	httpx.ErrorBody
//	@Router		/labs/crates/redeem [post]
func (h *Handler) redeemCrate(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req OpenCrateRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	st, err := h.svc.RedeemCrate(r.Context(), u.ID, req.Type)
	if err != nil {
		return err
	}
	return httpx.Created(w, st)
}

// start godoc
//
//	@Summary		Iniciar una instancia de laboratorio (máquina objetivo + máquina atacante)
//	@Description	Crea una red Docker /24 dedicada dentro de 172.20.0.0/16, levanta el contenedor objetivo y un contenedor atacante (Kali) en esa red, y conecta los nodos OpenVPN a la red.
//	@Description	Para alcanzar la máquina desde tu equipo: 1) `POST /vpn/generate` (una vez), 2) descarga `GET /vpn/config` y conéctate con OpenVPN, 3) ataca la IP `vpn_ip` de la respuesta (puerto del reto en `ports` de la plantilla). También puedes usar la terminal web (/terminal), que entra por la máquina atacante.
//	@Description	Solo se permite una instancia en ejecución por usuario; expira a los `max_time_minutes` de la plantilla.
//	@Tags			Labs
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		StartRequest	true	"Plantilla a desplegar"
//	@Success	201		{object}	models.LabInstance
//	@Failure	400		{object}	httpx.ErrorBody
//	@Failure	403		{object}	httpx.ErrorBody
//	@Router		/labs/start [post]
func (h *Handler) start(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var req StartRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	inst, err := h.svc.StartLab(r.Context(), u.ID, req.TemplateID, u.Role)
	if err != nil {
		return err
	}
	return httpx.Created(w, inst)
}

// active godoc
//
//	@Summary		Obtener la instancia de laboratorio activa del usuario (o null)
//	@Description	Incluye `vpn_ip`: la IP de la máquina objetivo, accesible solo con la VPN activa.
//	@Tags		Labs
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	InstanceWithTemplate
//	@Router		/labs/active [get]
func (h *Handler) active(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	inst, err := h.svc.Active(r.Context(), u.ID)
	if err != nil {
		return err
	}
	if inst == nil {
		return httpx.OK(w, nil)
	}
	return httpx.OK(w, inst)
}

// stop godoc
//
//	@Summary	Detener una instancia de laboratorio
//	@Tags		Labs
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la instancia"
//	@Success	201	{object}	map[string]string
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/labs/stop/{id} [post]
func (h *Handler) stop(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.Stop(r.Context(), u.ID, chi.URLParam(r, "id")); err != nil {
		return err
	}
	return httpx.Created(w, map[string]string{"message": "Lab stopped"})
}

// logs godoc
//
//	@Summary	Obtener las últimas N líneas de logs del contenedor (solo el dueño)
//	@Tags		Labs
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id		path		string	true	"ID de la instancia"
//	@Param		tail	query		int		false	"Número de líneas"	default(200)
//	@Success	200		{object}	LogsResponse
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/labs/{id}/logs [get]
func (h *Handler) logs(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	tail := 200
	if v := r.URL.Query().Get("tail"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			tail = n
		}
	}
	res, err := h.svc.Logs(r.Context(), u.ID, chi.URLParam(r, "id"), tail)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// heartbeat godoc
//
//	@Summary		Marcar el laboratorio activo como en uso
//	@Description	El frontend lo llama cada minuto mientras la página del reto está visible. Sin latidos, tráfico VPN ni envío de flags durante LAB_IDLE_MINUTES el laboratorio del usuario se libera.
//	@Tags			Labs
//	@Security		BearerAuth
//	@Produce		json
//	@Success		200	{object}	map[string]string
//	@Router			/labs/heartbeat [post]
func (h *Handler) heartbeat(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.Heartbeat(r.Context(), u.ID); err != nil {
		return err
	}
	return httpx.OK(w, map[string]string{"status": "ok"})
}

// hints godoc
//
//	@Summary		Estado de las pistas de un reto para el usuario
//	@Description	Cuántas pistas tiene, las ya reveladas (texto) y los puntos que daría resolverlo ahora y tras
//	@Description	revelar una más. Las pistas no reveladas nunca se envían (Fase 8G).
//	@Tags			Labs
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"ID de la plantilla"
//	@Success		200	{object}	HintState
//	@Failure		404	{object}	httpx.ErrorBody
//	@Router			/labs/templates/{id}/hints [get]
func (h *Handler) hints(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	st, err := h.svc.HintState(r.Context(), u.ID, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, st)
}

// nextHint godoc
//
//	@Summary		Revelar la siguiente pista
//	@Description	Revela la siguiente pista (en orden) y la registra. Cada pista revelada antes de resolver resta
//	@Description	puntos: round(P × (1 − 0,7 × k / N)). Revelarlas después de resolver no penaliza. Un doble clic
//	@Description	revela una sola. Con todas reveladas no cambia nada.
//	@Tags			Labs
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"ID de la plantilla"
//	@Description	En un reto bloqueado para el usuario (Fase 8H) responde 403 sin revelar ni penalizar.
//	@Success		200	{object}	HintState
//	@Failure		400	{object}	httpx.ErrorBody
//	@Failure		403	{object}	httpx.ErrorBody
//	@Failure		404	{object}	httpx.ErrorBody
//	@Router			/labs/templates/{id}/hints/next [post]
func (h *Handler) nextHint(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	st, err := h.svc.RevealNextHint(r.Context(), u.ID, u.Role, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, st)
}

// solution godoc
//
//	@Summary		Guía de resolución de un reto
//	@Description	Solo para quien lo resolvió, su autor o un admin; a cualquier otro, 403.
//	@Tags			Labs
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"ID de la plantilla"
//	@Success		200	{object}	SolutionResponse
//	@Failure		403	{object}	httpx.ErrorBody
//	@Failure		404	{object}	httpx.ErrorBody
//	@Router			/labs/templates/{id}/solution [get]
func (h *Handler) solution(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	s, err := h.svc.Solution(r.Context(), u.ID, u.Role, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, s)
}
