package tickets

import (
	"io"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

// Handler exposes the tickets: the player's routes (Routes) and the admin desk (AdminRoutes).
type Handler struct {
	svc  *Service
	auth func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth}
}

// Routes are the player's: file a ticket and read their own (mounted at /tickets, signed-in users only).
func (h *Handler) Routes(r chi.Router) {
	a := r.With(h.auth)
	a.Post("/", httpx.H(h.create))
	a.Get("/mine", httpx.H(h.mine))
	a.Get("/mine/unread", httpx.H(h.unread))
	a.Get("/mine/{id}", httpx.H(h.mineGet))
	a.Post("/mine/{id}/seen", httpx.H(h.seen))
	a.Get("/mine/{id}/messages/{mid}/image", httpx.H(h.mineImage))
}

// AdminRoutes are the desk (mounted at /admin/tickets, inside the admin-only group).
func (h *Handler) AdminRoutes(r chi.Router) {
	r.Get("/", httpx.H(h.list))
	r.Get("/{id}", httpx.H(h.get))
	r.Patch("/{id}/priority", httpx.H(h.priority))
	r.Patch("/{id}/status", httpx.H(h.status))
	r.Patch("/{id}/assign", httpx.H(h.assign))
	r.Post("/{id}/messages", httpx.H(h.reply))
	r.Get("/{id}/messages/{mid}/image", httpx.H(h.image))
	r.Post("/{id}/notes", httpx.H(h.note))
}

// create godoc
//
//	@Summary		Abrir un ticket de soporte (máx. 3 cada 10 minutos)
//	@Tags			Tickets
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		CreateInput	true	"Ticket"
//	@Success		201		{object}	Mine
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		429		{object}	httpx.ErrorBody
//	@Router			/tickets [post]
func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in CreateInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	t, err := h.svc.Create(r.Context(), u.ID, in)
	if err != nil {
		return err
	}
	return httpx.Created(w, t)
}

// mine godoc
//
//	@Summary	Mis tickets
//	@Tags		Tickets
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	Mine
//	@Router		/tickets/mine [get]
func (h *Handler) mine(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	out, err := h.svc.MineList(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// mineGet godoc
//
//	@Summary	Un ticket propio con las respuestas de los administradores (sin notas internas)
//	@Tags		Tickets
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del ticket"
//	@Success	200	{object}	Mine
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/tickets/mine/{id} [get]
func (h *Handler) mineGet(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	t, err := h.svc.MineGet(r.Context(), chi.URLParam(r, "id"), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, t)
}

// unread godoc
//
//	@Summary	Cuántos de mis tickets tienen una respuesta sin abrir
//	@Tags		Tickets
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	map[string]int
//	@Router		/tickets/mine/unread [get]
func (h *Handler) unread(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	n, err := h.svc.Unread(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, map[string]int{"count": n})
}

// seen godoc
//
//	@Summary	Marcar como leídas las respuestas de un ticket propio
//	@Tags		Tickets
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del ticket"
//	@Success	200	{object}	map[string]bool
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/tickets/mine/{id}/seen [post]
func (h *Handler) seen(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.MarkSeen(r.Context(), chi.URLParam(r, "id"), u.ID); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// mineImage godoc
//
//	@Summary	Imagen adjunta a una respuesta de un ticket propio
//	@Tags		Tickets
//	@Security	BearerAuth
//	@Produce	image/png,image/jpeg,image/webp
//	@Param		id	path	string	true	"ID del ticket"
//	@Param		mid	path	string	true	"ID de la respuesta"
//	@Success	200	{file}	binary
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/tickets/mine/{id}/messages/{mid}/image [get]
func (h *Handler) mineImage(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	mime, data, err := h.svc.MineImage(r.Context(), chi.URLParam(r, "id"), chi.URLParam(r, "mid"), u.ID)
	if err != nil {
		return err
	}
	return writeImage(w, mime, data)
}

// list godoc
//
//	@Summary	Tickets de soporte (administradores)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	Summary
//	@Router		/admin/tickets [get]
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	out, err := h.svc.List(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, out)
}

// get godoc
//
//	@Summary	Detalle de un ticket con respuestas y notas internas
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del ticket"
//	@Success	200	{object}	Detail
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/admin/tickets/{id} [get]
func (h *Handler) get(w http.ResponseWriter, r *http.Request) error {
	d, err := h.svc.Get(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, d)
}

type priorityInput struct {
	Priority string `json:"priority" validate:"required"`
}
type statusInput struct {
	Status string `json:"status" validate:"required"`
}
type assignInput struct {
	AdminID string `json:"adminId"`
}
type textInput struct {
	Body string `json:"body" validate:"required,max=10000"`
}

// priority godoc
//
//	@Summary	Cambiar la prioridad de un ticket (alta, media o baja)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string			true	"ID del ticket"
//	@Param		body	body		priorityInput	true	"Prioridad"
//	@Success	200		{object}	map[string]bool
//	@Router		/admin/tickets/{id}/priority [patch]
func (h *Handler) priority(w http.ResponseWriter, r *http.Request) error {
	var in priorityInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := h.svc.SetPriority(r.Context(), chi.URLParam(r, "id"), in.Priority); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// status godoc
//
//	@Summary	Cerrar o reabrir un ticket (open | closed)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string		true	"ID del ticket"
//	@Param		body	body		statusInput	true	"Estado"
//	@Success	200		{object}	map[string]bool
//	@Router		/admin/tickets/{id}/status [patch]
func (h *Handler) status(w http.ResponseWriter, r *http.Request) error {
	var in statusInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := h.svc.SetStatus(r.Context(), chi.URLParam(r, "id"), in.Status); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// assign godoc
//
//	@Summary	Asignar un ticket a otro administrador (adminId vacío = sin asignar)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string			true	"ID del ticket"
//	@Param		body	body		assignInput		true	"Administrador"
//	@Success	200		{object}	map[string]bool
//	@Router		/admin/tickets/{id}/assign [patch]
func (h *Handler) assign(w http.ResponseWriter, r *http.Request) error {
	var in assignInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if err := h.svc.Assign(r.Context(), chi.URLParam(r, "id"), in.AdminID); err != nil {
		return err
	}
	return httpx.OK(w, map[string]bool{"ok": true})
}

// reply godoc
//
//	@Summary		Responder un ticket (texto y, opcionalmente, una imagen PNG/JPG/WEBP de máx. 2 MB)
//	@Tags			Admin
//	@Security		BearerAuth
//	@Accept			mpfd
//	@Produce		json
//	@Param			id		path		string	true	"ID del ticket"
//	@Param			body	formData	string	true	"Texto de la respuesta"
//	@Param			image	formData	file	false	"Imagen de apoyo"
//	@Success		201		{object}	Message
//	@Failure		400		{object}	httpx.ErrorBody
//	@Router			/admin/tickets/{id}/messages [post]
func (h *Handler) reply(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	limit := int64(MaxImageBytes + (256 << 10))
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if err := r.ParseMultipartForm(limit); err != nil {
		return httpx.BadRequest("La imagen supera el máximo de 2 MB o la petición no es multipart/form-data")
	}
	var data []byte
	if f, _, err := r.FormFile("image"); err == nil {
		defer f.Close()
		if data, err = io.ReadAll(io.LimitReader(f, MaxImageBytes+1)); err != nil {
			return httpx.BadRequest("No se pudo leer la imagen")
		}
	}
	m, err := h.svc.Reply(r.Context(), chi.URLParam(r, "id"), u.ID, r.FormValue("body"), data)
	if err != nil {
		return err
	}
	return httpx.Created(w, m)
}

// image godoc
//
//	@Summary	Imagen adjunta a una respuesta
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	image/png,image/jpeg,image/webp
//	@Param		id	path	string	true	"ID del ticket"
//	@Param		mid	path	string	true	"ID de la respuesta"
//	@Success	200	{file}	binary
//	@Router		/admin/tickets/{id}/messages/{mid}/image [get]
func (h *Handler) image(w http.ResponseWriter, r *http.Request) error {
	mime, data, err := h.svc.Image(r.Context(), chi.URLParam(r, "id"), chi.URLParam(r, "mid"))
	if err != nil {
		return err
	}
	return writeImage(w, mime, data)
}

func writeImage(w http.ResponseWriter, mime string, data []byte) error {
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=300")
	_, err := w.Write(data)
	return err
}

// note godoc
//
//	@Summary	Añadir una nota interna (solo la ven los administradores)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string		true	"ID del ticket"
//	@Param		body	body		textInput	true	"Nota"
//	@Success	201		{object}	Note
//	@Router		/admin/tickets/{id}/notes [post]
func (h *Handler) note(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var in textInput
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	n, err := h.svc.AddNote(r.Context(), chi.URLParam(r, "id"), u.ID, in.Body)
	if err != nil {
		return err
	}
	return httpx.Created(w, n)
}
