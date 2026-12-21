// Package admin exposes the administrative API: templates, machine uploads,
// challenge review, instances, users, flags and audit logs.
package admin

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"
	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/labs"
	"ctf-platform/backend/internal/labstore"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/review"
	"ctf-platform/backend/internal/vpn"
)

// CreateTemplateRequest is the body of POST /admin/templates.
type CreateTemplateRequest struct {
	Name           string   `json:"name" validate:"required" example:"Basic Web Challenge"`
	Description    *string  `json:"description" example:"Reto web vulnerable a SQL injection"`
	DockerImage    string   `json:"docker_image" validate:"required" example:"ctf/basic-web:latest"`
	DockerContext  *string  `json:"docker_context" example:"basic-web"`
	Difficulty     string   `json:"difficulty" validate:"required,oneof=easy medium hard insane" enums:"easy,medium,hard,insane" example:"easy"`
	MaxTimeMinutes int      `json:"max_time_minutes" validate:"required,min=5,max=480" example:"60"`
	CPULimit       *float64 `json:"cpu_limit" validate:"omitempty,min=0.1,max=4" example:"0.5"`
	MemoryLimit    *string  `json:"memory_limit" example:"256m"`
	Category       *string  `json:"category" example:"web"`
	DeliveryMode   *string  `json:"delivery_mode" example:"container"`
	Ports          *string  `json:"ports" example:"80"`
}

type CreateFlagRequest struct {
	TemplateID string `json:"templateId" validate:"required,uuid"`
	Flag       string `json:"flag" validate:"required" example:"CTF{my_secret_flag}"`
	Points     int    `json:"points" validate:"required,min=1" example:"100"`
}

type Service struct {
	db    *sqlx.DB
	cfg   *config.Config
	labs  *labs.Service
	flags *flags.Service
	vpn   *vpn.Service
	store *labstore.Store
	ident IdentityDeleter // Logto; nil in tests
	// destroyLab tears one running lab down; nil means labs.ForceDestroy (tests replace it).
	destroyLab func(ctx context.Context, instanceID string) error
}

func NewService(d *sqlx.DB, cfg *config.Config, l *labs.Service, f *flags.Service, v *vpn.Service, ls *labstore.Store) *Service {
	return &Service{db: d, cfg: cfg, labs: l, flags: f, vpn: v, store: ls}
}

func (s *Service) CreateTemplate(ctx context.Context, r CreateTemplateRequest) (*models.LabTemplate, error) {
	in := labs.TemplateInput{
		Name: r.Name, Description: r.Description, DockerImage: r.DockerImage, DockerContext: r.DockerContext,
		Difficulty: r.Difficulty, MaxTimeMinutes: r.MaxTimeMinutes,
	}
	if r.CPULimit != nil {
		in.CPULimit = *r.CPULimit
	}
	if r.MemoryLimit != nil {
		in.MemoryLimit = *r.MemoryLimit
	}
	if r.Category != nil {
		in.Category = *r.Category
	}
	if r.DeliveryMode != nil {
		in.DeliveryMode = *r.DeliveryMode
	}
	if r.Ports != nil {
		in.Ports = *r.Ports
	}
	return s.labs.CreateTemplate(ctx, in)
}

type UploadedFile struct {
	Name   string
	Header *multipart.FileHeader
}

type UploadMachineRequest struct {
	Name           string
	Difficulty     string
	MaxTimeMinutes *int
	CPULimit       *float64
	MemoryLimit    string
	ContextSlug    string
	Ports          string
}

type UploadMachineResponse struct {
	Message      string              `json:"message"`
	Template     *models.LabTemplate `json:"template"`
	ContextPath  string              `json:"contextPath"`
	FilesWritten int                 `json:"filesWritten"`
}

var slugClean = regexp.MustCompile(`[^a-z0-9\s-]`)
var slugSpaces = regexp.MustCompile(`\s+`)
var slugDashes = regexp.MustCompile(`-+`)

func toSlug(in string) string {
	t := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ := transform.String(t, strings.ToLower(in))
	s = slugClean.ReplaceAllString(s, "")
	s = slugSpaces.ReplaceAllString(strings.TrimSpace(s), "-")
	s = slugDashes.ReplaceAllString(s, "-")
	if len(s) > 50 {
		s = s[:50]
	}
	if s == "" {
		return fmt.Sprintf("machine-%d", time.Now().UnixMilli())
	}
	return s
}

func sanitizeRelative(in string) (string, error) {
	n := strings.TrimLeft(strings.ReplaceAll(in, "\\", "/"), "/")
	if n == "" {
		return "", nil
	}
	if strings.Contains(n, "..") {
		return "", httpx.BadRequest("Invalid path segment in file: " + in)
	}
	return n, nil
}

// uniqueSlug returns slug, or slug-N, that is neither in the lab cache nor in the object store.
func (s *Service) uniqueSlug(ctx context.Context, slug string) (string, error) {
	candidate, i := slug, 1
	for ; i < 1000; i++ {
		_, statErr := os.Stat(filepath.Join(s.cfg.LabsPath, candidate))
		inStore, err := s.store.Exists(ctx, candidate)
		if err != nil {
			return "", err
		}
		// Deleted templates keep their row (and docker_image): their name is never reused, or the
		// scanner and the image cache would mix the new lab with the old one.
		var inDB bool
		if err := s.db.GetContext(ctx, &inDB, `SELECT EXISTS(SELECT 1 FROM lab_templates WHERE docker_image = $1 OR docker_context = $1)`,
			candidate); err != nil {
			return "", err
		}
		if statErr != nil && !inStore && !inDB {
			return candidate, nil
		}
		candidate = fmt.Sprintf("%s-%d", slug, i)
	}
	return "", httpx.BadRequest("No hay un nombre libre para el reto")
}

func readHeader(h *multipart.FileHeader) ([]byte, error) {
	f, err := h.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}

func (s *Service) UploadMachine(ctx context.Context, req UploadMachineRequest, dockerfile *multipart.FileHeader, machine []*multipart.FileHeader) (*UploadMachineResponse, error) {
	if dockerfile == nil {
		return nil, httpx.BadRequest("Dockerfile is required")
	}
	base := req.ContextSlug
	if base == "" {
		base = req.Name
	}
	if s.store == nil {
		return nil, errors.New("admin: no lab store configured")
	}
	slug, err := s.uniqueSlug(ctx, toSlug(base))
	if err != nil {
		return nil, err
	}
	if !labstore.ValidContext(slug) {
		return nil, httpx.BadRequest("Nombre de reto no válido: " + slug)
	}
	data, err := readHeader(dockerfile)
	if err != nil {
		return nil, err
	}
	files := []labstore.File{{Path: "Dockerfile", Data: data}}
	for _, fh := range machine {
		name := fh.Filename
		rel, err := sanitizeRelative(name)
		if err != nil {
			return nil, err
		}
		if rel == "" {
			continue
		}
		b, err := readHeader(fh)
		if err != nil {
			return nil, err
		}
		files = append(files, labstore.File{Path: rel, Data: b})
	}
	// The object store is the source of truth; the cache copy is what Docker builds from.
	if _, err := s.store.Publish(ctx, slug, files); err != nil {
		if errors.Is(err, labstore.ErrExists) {
			return nil, httpx.BadRequest("Ya existe un reto con ese nombre")
		}
		return nil, httpx.BadRequest("Ficheros no válidos: " + err.Error())
	}
	if err := s.store.Materialize(ctx, slug); err != nil {
		return nil, err
	}
	diff := req.Difficulty
	if diff == "" {
		diff = "medium"
	}
	mt := 60
	if req.MaxTimeMinutes != nil {
		mt = *req.MaxTimeMinutes
	}
	cpu := 0.5
	if req.CPULimit != nil {
		cpu = *req.CPULimit
	}
	mem := req.MemoryLimit
	if mem == "" {
		mem = "256m"
	}
	ports := req.Ports
	if ports == "" {
		ports = "80"
	}
	t, err := s.labs.CreateTemplate(ctx, labs.TemplateInput{
		Name: req.Name, DockerImage: slug, DockerContext: &slug, Difficulty: diff, MaxTimeMinutes: mt,
		CPULimit: cpu, MemoryLimit: mem, Ports: ports,
	})
	if err != nil {
		return nil, err
	}
	return &UploadMachineResponse{Message: "Machine template uploaded successfully.", Template: t, ContextPath: slug, FilesWritten: len(machine) + 1}, nil
}

// AdminUser is a row of the users tab: the summary plus the public nickname ("" when there is none).
type AdminUser struct {
	models.UserSummary
	Nickname string `db:"nickname" json:"nickname"`
}

func (s *Service) Users(ctx context.Context) ([]AdminUser, error) {
	users := []AdminUser{}
	err := s.db.SelectContext(ctx, &users, `SELECT id, email, role, is_active, created_at, COALESCE(NULLIF(trim(nickname), ''), '') AS nickname
		FROM users ORDER BY created_at DESC`)
	return users, err
}

type ToggleResponse struct {
	ID       string `db:"id" json:"id"`
	IsActive bool   `db:"is_active" json:"is_active"`
}

// ToggleUser switches a user on or off. Nobody can switch off their own account (an admin who did would lock
// themselves out of the panel): the caller is `actorID`.
func (s *Service) ToggleUser(ctx context.Context, actorID, id string) (*ToggleResponse, error) {
	if actorID != "" && actorID == id {
		return nil, httpx.BadRequest("No puedes desactivar tu propia cuenta")
	}
	var res ToggleResponse
	err := s.db.GetContext(ctx, &res, `UPDATE users SET is_active = NOT is_active WHERE id::text = $1 RETURNING id, is_active`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("User not found")
	}
	if err != nil {
		return nil, err
	}
	if !res.IsActive {
		go func(uid string) {
			c, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()
			if s.vpn != nil {
				s.vpn.RevokeCert(c, uid)
			}
			// Without a certificate the tunnel is gone and the labs are unreachable: stop them too, as
			// DeleteUser does, so they do not keep running (and consuming resources) until they expire.
			s.stopLabsOf(c, uid)
		}(res.ID)
	}
	// RNF-10 criterion 2: who enabled or disabled whom, and when (audit_logs.timestamp).
	action := "admin.user_enable"
	if !res.IsActive {
		action = "admin.user_disable"
	}
	s.LogAction(ctx, actorID, action, map[string]any{"target_id": res.ID, "is_active": res.IsActive})
	return &res, nil
}

// stopLabsOf destroys every running lab of a user. A failure is logged, never returned: the account is already off.
func (s *Service) stopLabsOf(ctx context.Context, userID string) {
	destroy := s.destroyLab
	if destroy == nil && s.labs != nil {
		destroy = s.labs.ForceDestroy
	}
	if destroy == nil {
		return
	}
	var running []string
	if err := s.db.SelectContext(ctx, &running, `SELECT id FROM lab_instances WHERE user_id = $1 AND status = 'running'`, userID); err != nil {
		slog.Warn("could not list the running labs of a disabled user", "user", userID, "err", err)
		return
	}
	for _, id := range running {
		if err := destroy(ctx, id); err != nil {
			slog.Warn("could not stop a lab of a disabled user", "user", userID, "instance", id, "err", err)
		}
	}
}

type AuditEntry struct {
	models.AuditLog
	User *models.UserSummary `json:"user"`
	// Nickname is the user's public name ("" when they have none).
	Nickname string `json:"nickname"`
}

// AuditFilter narrows the audit trail: a module (retos, eventos, comunidad, recompensas, ajustes, admin),
// "admin" to keep only what admins did, and how many rows (1–500, default 100).
type AuditFilter struct {
	Module string
	Role   string
	Limit  int
}

func (s *Service) Audit(ctx context.Context, f AuditFilter) ([]AuditEntry, error) {
	if f.Limit < 1 || f.Limit > 500 {
		f.Limit = 100
	}
	type row struct {
		models.AuditLog
		Nickname string     `db:"nickname"`
		Email    *string    `db:"email"`
		Role     *string    `db:"role"`
		Active   *bool      `db:"is_active"`
		Created  *time.Time `db:"u_created_at"`
	}
	var rows []row
	err := s.db.SelectContext(ctx, &rows, `
		SELECT al.*, COALESCE(NULLIF(trim(u.nickname), ''), '') AS nickname, u.email, u.role::text AS role,
			u.is_active, u.created_at AS u_created_at
		FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id
		WHERE ($1 = '' OR al.module = $1) AND ($2 = '' OR al.actor_role = $2 OR ($2 = 'staff' AND al.actor_role IN ('moderador','admin')))
		ORDER BY al.timestamp DESC LIMIT $3`, f.Module, f.Role, f.Limit)
	if err != nil {
		return nil, err
	}
	out := make([]AuditEntry, 0, len(rows))
	for _, r := range rows {
		e := AuditEntry{AuditLog: r.AuditLog, Nickname: r.Nickname}
		if r.UserID != nil && r.Email != nil {
			e.User = &models.UserSummary{ID: *r.UserID, Email: *r.Email, Role: derefStr(r.Role), IsActive: r.Active != nil && *r.Active}
			if r.Created != nil {
				e.User.CreatedAt = *r.Created
			}
		}
		out = append(out, e)
	}
	return out, nil
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// LogAction writes one audit_logs row. A failure is logged, never returned: the action already happened.
func (s *Service) LogAction(ctx context.Context, userID, action string, meta map[string]any) {
	var uid any
	if userID != "" {
		uid = userID
	}
	if _, err := s.db.ExecContext(context.WithoutCancel(ctx), `INSERT INTO audit_logs (user_id, action, metadata, actor_role, module, status)
		VALUES ($1, $2, $3, (SELECT role::text FROM users WHERE id = $1), 'admin', 200)`,
		uid, action, db.NewJSON(meta)); err != nil {
		slog.Error("audit log failed", "action", action, "err", err)
	}
}

// ----- HTTP -----

type Handler struct {
	svc    *Service
	labs   *labs.Service
	review *review.Service
}

func NewHandler(s *Service, l *labs.Service, r *review.Service) *Handler {
	return &Handler{svc: s, labs: l, review: r}
}

func (h *Handler) Routes(r chi.Router) {
	r.Post("/templates", httpx.H(h.createTemplate))
	r.Post("/templates/review", httpx.H(h.submitReview))
	r.Post("/templates/review/metadata", httpx.H(h.inferMetadata))
	r.Get("/templates/review/{jobId}", httpx.H(h.reviewStatus))
	r.Delete("/templates/review/{jobId}", httpx.H(h.cancelReview))
	r.Post("/templates/upload-machine", httpx.H(h.uploadMachine))
	r.Get("/templates", httpx.H(h.templates))
	r.Patch("/templates/{id}", httpx.H(h.updateTemplate))
	r.Delete("/templates/{id}", httpx.H(h.deleteTemplate))
	r.Get("/instances", httpx.H(h.instances))
	r.Delete("/instances/{id}", httpx.H(h.destroyInstance))
	r.Get("/users", httpx.H(h.users))
	r.Get("/vpn/sessions", httpx.H(h.vpnSessions))
	r.Patch("/users/{id}/toggle-active", httpx.H(h.toggleUser))
	r.Delete("/users/{id}", httpx.H(h.deleteUser))
	r.Post("/flags", httpx.H(h.createFlag))
	r.Get("/audit", httpx.H(h.audit))
}

// createTemplate godoc
//
//	@Summary	Crear una plantilla de laboratorio
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		CreateTemplateRequest	true	"Plantilla"
//	@Success	201		{object}	models.LabTemplate
//	@Failure	403		{object}	httpx.ErrorBody
//	@Router		/admin/templates [post]
func (h *Handler) createTemplate(w http.ResponseWriter, r *http.Request) error {
	var req CreateTemplateRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	t, err := h.svc.CreateTemplate(r.Context(), req)
	if err != nil {
		return err
	}
	return httpx.Created(w, t)
}

func formStr(r *http.Request, k string) string { return strings.TrimSpace(r.FormValue(k)) }

// submitReview godoc
//
//	@Summary		Enviar plantilla al pipeline de revisión con IA (DeepSeek); responde 202
//	@Description	Ruta el envío por RabbitMQ → review-worker → DeepSeek. Solo crea la plantilla si el veredicto es "valid".
//	@Tags			Admin
//	@Security		BearerAuth
//	@Accept			multipart/form-data
//	@Produce		json
//	@Param			name				formData	string	true	"Nombre"
//	@Param			description			formData	string	false	"Descripción"
//	@Param			docker_image		formData	string	false	"Imagen Docker"
//	@Param			difficulty			formData	string	true	"Dificultad"	Enums(easy, medium, hard, insane)
//	@Param			max_time_minutes	formData	int		true	"Tiempo máximo (5-480)"
//	@Param			cpu_limit			formData	number	false	"CPU (0.1-4)"
//	@Param			memory_limit		formData	string	false	"Memoria, p.ej. 256m"
//	@Param			category			formData	string	false	"Categoría"
//	@Param			delivery_mode		formData	string	true	"container (Dockerfile + docker_image) | download (solo archivos); obligatorio"
//	@Param			ports				formData	string	false	"Puertos separados por coma"
//	@Param			flag				formData	string	true	"Flag del reto"
//	@Param			points				formData	int		true	"Puntos (1-10000)"
//	@Param			files				formData	file	true	"Archivos del reto (o un .zip)"
//	@Success		202					{object}	review.SubmitResponse
//	@Router			/admin/templates/review [post]
func (h *Handler) submitReview(w http.ResponseWriter, r *http.Request) error {
	req, files, err := review.ParseForm(r)
	if err != nil {
		return err
	}
	if u, ok := httpx.UserFrom(r.Context()); ok {
		req.SubmittedBy = &u.ID // the admin is the author of what they upload
	}
	res, err := h.review.Submit(r.Context(), req, files)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusAccepted, res)
	return nil
}

// inferMetadata godoc
//
//	@Summary	Inferir metadatos de una plantilla a partir de los archivos subidos
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		multipart/form-data
//	@Produce	json
//	@Param		files	formData	file	true	"Archivos del reto (o un .zip)"
//	@Success	201		{object}	map[string]interface{}
//	@Router		/admin/templates/review/metadata [post]
func (h *Handler) inferMetadata(w http.ResponseWriter, r *http.Request) error {
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return httpx.BadRequest("Se esperaba multipart/form-data")
	}
	files, err := review.CollectFiles(r, "files")
	if err != nil {
		return err
	}
	res, err := h.review.InferMetadata(r.Context(), files)
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// reviewStatus godoc
//
//	@Summary	Consultar el estado de un trabajo de revisión
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		jobId	path		string	true	"ID del trabajo"
//	@Success	200		{object}	models.TemplateReview
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/admin/templates/review/{jobId} [get]
func (h *Handler) reviewStatus(w http.ResponseWriter, r *http.Request) error {
	res, err := h.review.Status(r.Context(), chi.URLParam(r, "jobId"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// cancelReview godoc
//
//	@Summary	Cancelar un trabajo de revisión en curso
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		jobId	path		string	true	"ID del trabajo"
//	@Success	200		{object}	models.TemplateReview
//	@Failure	404		{object}	httpx.ErrorBody
//	@Failure	409		{object}	httpx.ErrorBody
//	@Router		/admin/templates/review/{jobId} [delete]
func (h *Handler) cancelReview(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	res, err := h.review.Cancel(r.Context(), u, chi.URLParam(r, "jobId"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// uploadMachine godoc
//
//	@Summary	Subir una plantilla de máquina (Dockerfile + archivos)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		multipart/form-data
//	@Produce	json
//	@Param		name				formData	string	true	"Nombre"
//	@Param		difficulty			formData	string	false	"Dificultad"	Enums(easy, medium, hard, insane)
//	@Param		max_time_minutes	formData	number	false	"Tiempo máximo (5-480)"
//	@Param		cpu_limit			formData	number	false	"CPU (0.1-4)"
//	@Param		memory_limit		formData	string	false	"Memoria, p.ej. 256m"
//	@Param		context_slug		formData	string	false	"Slug del contexto"
//	@Param		ports				formData	string	false	"Puertos"
//	@Param		dockerfile			formData	file	true	"Dockerfile"
//	@Param		machineFiles		formData	file	false	"Archivos adicionales"
//	@Success	201					{object}	UploadMachineResponse
//	@Router		/admin/templates/upload-machine [post]
func (h *Handler) uploadMachine(w http.ResponseWriter, r *http.Request) error {
	if err := r.ParseMultipartForm(64 << 20); err != nil {
		return httpx.BadRequest("Se esperaba multipart/form-data")
	}
	var msgs []string
	req := UploadMachineRequest{
		Name: formStr(r, "name"), Difficulty: formStr(r, "difficulty"), MemoryLimit: formStr(r, "memory_limit"),
		ContextSlug: formStr(r, "context_slug"), Ports: formStr(r, "ports"),
	}
	if req.Name == "" {
		msgs = append(msgs, "name should not be empty")
	}
	switch req.Difficulty {
	case "", "easy", "medium", "hard", "insane":
	default:
		msgs = append(msgs, "difficulty must be one of the following values: easy, medium, hard, insane")
	}
	if v := formStr(r, "max_time_minutes"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 5 || n > 480 {
			msgs = append(msgs, "max_time_minutes must be a number between 5 and 480")
		} else {
			req.MaxTimeMinutes = &n
		}
	}
	if v := formStr(r, "cpu_limit"); v != "" {
		c, err := strconv.ParseFloat(v, 64)
		if err != nil || c < 0.1 || c > 4 {
			msgs = append(msgs, "cpu_limit must be a number between 0.1 and 4")
		} else {
			req.CPULimit = &c
		}
	}
	if len(msgs) > 0 {
		return &httpx.Error{Status: 400, Message: msgs}
	}
	var df *multipart.FileHeader
	if hs := r.MultipartForm.File["dockerfile"]; len(hs) > 0 {
		df = hs[0]
	}
	res, err := h.svc.UploadMachine(r.Context(), req, df, r.MultipartForm.File["machineFiles"])
	if err != nil {
		return err
	}
	return httpx.Created(w, res)
}

// updateTemplate godoc
//
//	@Summary	Actualizar parcialmente una plantilla
//	@Tags		Admin
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string				true	"ID de la plantilla"
//	@Param		body	body		labs.TemplatePatch	true	"Campos a actualizar"
//	@Success	200		{object}	models.LabTemplate
//	@Failure	404		{object}	httpx.ErrorBody
//	@Router		/admin/templates/{id} [patch]
func (h *Handler) updateTemplate(w http.ResponseWriter, r *http.Request) error {
	var p labs.TemplatePatch
	if err := httpx.DecodeLoose(r, &p); err != nil {
		return err
	}
	t, err := h.labs.UpdateTemplate(r.Context(), chi.URLParam(r, "id"), p)
	if err != nil {
		return err
	}
	u, _ := httpx.UserFrom(r.Context())
	action := "template.update"
	if p.IsActive != nil {
		action = "template.enable"
		if !*p.IsActive {
			action = "template.disable"
		}
	}
	meta := map[string]any{"template_id": t.ID, "name": t.Name}
	if p.Shared != nil {
		meta["shared"] = *p.Shared
	}
	h.svc.LogAction(r.Context(), u.ID, action, meta)
	return httpx.OK(w, t)
}

// templates godoc
//
//	@Summary	Listar todas las plantillas no eliminadas (incluidas las deshabilitadas)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	models.LabTemplateView
//	@Router		/admin/templates [get]
func (h *Handler) templates(w http.ResponseWriter, r *http.Request) error {
	res, err := h.labs.AdminTemplates(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// deleteTemplate godoc
//
//	@Summary		Eliminar una plantilla (borrado lógico)
//	@Description	Para sus instancias, borra sus ficheros (labs/<contexto>/ y challenges/<clave>/ en MinIO) y la
//	@Description	marca como eliminada. Se conservan la fila, sus flags y los envíos (user_flags): los puntos y el
//	@Description	ranking no cambian. Repetirlo sobre una plantilla ya eliminada reintenta la limpieza.
//	@Tags			Admin
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"ID de la plantilla"
//	@Success		200	{object}	labs.DeleteResult
//	@Failure		404	{object}	httpx.ErrorBody
//	@Router			/admin/templates/{id} [delete]
func (h *Handler) deleteTemplate(w http.ResponseWriter, r *http.Request) error {
	u, _ := httpx.UserFrom(r.Context())
	res, err := h.labs.DeleteTemplate(r.Context(), chi.URLParam(r, "id"))
	if res == nil && err != nil {
		var he *httpx.Error
		if errors.As(err, &he) {
			return err // 404: nothing happened
		}
	}
	meta := map[string]any{"template_id": chi.URLParam(r, "id")}
	if res != nil {
		meta["name"], meta["already_deleted"] = res.Name, res.AlreadyDeleted
		meta["stopped_instances"], meta["removed_files"], meta["kept_files"] = res.StoppedInstances, res.RemovedFiles, res.KeptFiles
	}
	if err != nil {
		meta["error"] = err.Error()
	}
	h.svc.LogAction(r.Context(), u.ID, "template.delete", meta)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// instances godoc
//
//	@Summary	Listar instancias activas de todos los usuarios
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	labs.InstanceWithRelations
//	@Router		/admin/instances [get]
func (h *Handler) instances(w http.ResponseWriter, r *http.Request) error {
	res, err := h.labs.AllActive(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// destroyInstance godoc
//
//	@Summary	Forzar la destrucción de una instancia
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la instancia"
//	@Success	200	{object}	map[string]string
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/admin/instances/{id} [delete]
func (h *Handler) destroyInstance(w http.ResponseWriter, r *http.Request) error {
	if err := h.labs.ForceDestroy(r.Context(), chi.URLParam(r, "id")); err != nil {
		return err
	}
	return httpx.OK(w, map[string]string{"message": "Instance destroyed"})
}

// users godoc
//
//	@Summary	Listar usuarios
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{array}	AdminUser
//	@Router		/admin/users [get]
func (h *Handler) users(w http.ResponseWriter, r *http.Request) error {
	u, err := h.svc.Users(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, u)
}

// toggleUser godoc
//
//	@Summary	Activar/desactivar un usuario (al desactivar se revoca su certificado VPN)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del usuario"
//	@Success	200	{object}	ToggleResponse
//	@Failure	400	{object}	httpx.ErrorBody
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/admin/users/{id}/toggle-active [patch]
func (h *Handler) toggleUser(w http.ResponseWriter, r *http.Request) error {
	actor, _ := httpx.UserFrom(r.Context())
	res, err := h.svc.ToggleUser(r.Context(), actor.ID, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// createFlag godoc
//
//	@Summary		Crear la flag de una plantilla que no tiene ninguna
//	@Description	Un reto tiene una sola flag: si ya tiene una, 400 (una segunda daría puntos dos veces).
//	@Tags			Admin
//	@Security		BearerAuth
//	@Accept			json
//	@Produce		json
//	@Param			body	body		CreateFlagRequest	true	"Flag"
//	@Success		201		{object}	models.Flag
//	@Failure		400		{object}	httpx.ErrorBody
//	@Failure		404		{object}	httpx.ErrorBody
//	@Router			/admin/flags [post]
func (h *Handler) createFlag(w http.ResponseWriter, r *http.Request) error {
	var req CreateFlagRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	f, err := h.svc.flags.Create(r.Context(), req.TemplateID, req.Flag, req.Points)
	if err != nil {
		return err
	}
	return httpx.Created(w, f)
}

// audit godoc
//
//	@Summary	Consultar los registros de auditoría (últimos 100 por defecto)
//	@Tags		Admin
//	@Security	BearerAuth
//	@Produce	json
//	@Param		module	query	string	false	"Módulo"	Enums(retos, eventos, comunidad, recompensas, ajustes, admin)
//	@Param		role	query	string	false	"Solo acciones de este rol"	Enums(user, moderador, admin, staff)
//	@Param		limit	query	int		false	"Máximo de filas (1-500)"	default(100)
//	@Success	200	{array}	AuditEntry
//	@Router		/admin/audit [get]
func (h *Handler) audit(w http.ResponseWriter, r *http.Request) error {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	res, err := h.svc.Audit(r.Context(), AuditFilter{Module: r.URL.Query().Get("module"), Role: r.URL.Query().Get("role"), Limit: limit})
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

var (
	_ = db.StringList{}
	_ = slog.Info
)
