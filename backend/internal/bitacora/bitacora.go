// Package bitacora implements the per-user pentest journal.
package bitacora

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

const (
	TypeNote         = "note"
	TypeFlagCaptured = "flag_captured"
	PhaseRecon       = "reconnaissance"
	PhaseAccess      = "gaining_access"
)

// CreateEntry is the request body for creating/updating entries.
type CreateEntry struct {
	LabTemplateID    *string   `json:"lab_template_id" example:"7d1c0b1e-0000-0000-0000-000000000000"`
	LabInstanceID    *string   `json:"lab_instance_id"`
	EntryType        *string   `json:"entry_type" enums:"note,flag_captured,tool_used,recon,exploit,privesc,custom"`
	Title            *string   `json:"title" example:"Escaneo inicial"`
	Content          *string   `json:"content" example:"Se detectaron los puertos 22 y 80."`
	ToolsUsed        *[]string `json:"tools_used"`
	CommandsExecuted *[]string `json:"commands_executed"`
	Phase            *string   `json:"phase" enums:"reconnaissance,scanning,gaining_access,maintaining_access,covering_tracks"`
}

type Stats struct {
	TotalEntries  int      `json:"total_entries"`
	FlagsCaptured int      `json:"flags_captured"`
	LabsAttempted int      `json:"labs_attempted"`
	ToolsUsed     []string `json:"tools_used"`
	PhasesCovered []string `json:"phases_covered"`
}

type Export struct {
	UserID     string                 `json:"user_id"`
	ExportedAt string                 `json:"exported_at"`
	Entries    []models.BitacoraEntry `json:"entries"`
	Stats      Stats                  `json:"stats"`
	Markdown   string                 `json:"markdown"`
}

type Service struct{ db *sqlx.DB }

func NewService(d *sqlx.DB) *Service { return &Service{db: d} }

var validTypes = map[string]bool{"note": true, "flag_captured": true, "tool_used": true, "recon": true, "exploit": true, "privesc": true, "custom": true}
var validPhases = map[string]bool{"reconnaissance": true, "scanning": true, "gaining_access": true, "maintaining_access": true, "covering_tracks": true}

func (s *Service) Create(ctx context.Context, userID string, c CreateEntry) (*models.BitacoraEntry, error) {
	if c.Title == nil || *c.Title == "" || c.Content == nil {
		return nil, httpx.BadRequest("title and content are required")
	}
	entryType := TypeNote
	if c.EntryType != nil {
		if !validTypes[*c.EntryType] {
			return nil, httpx.BadRequest("invalid entry_type")
		}
		entryType = *c.EntryType
	}
	phase := PhaseRecon
	if c.Phase != nil {
		if !validPhases[*c.Phase] {
			return nil, httpx.BadRequest("invalid phase")
		}
		phase = *c.Phase
	}
	tools, cmds := db.StringList{}, db.StringList{}
	if c.ToolsUsed != nil {
		tools = *c.ToolsUsed
	}
	if c.CommandsExecuted != nil {
		cmds = *c.CommandsExecuted
	}
	var e models.BitacoraEntry
	err := s.db.GetContext(ctx, &e, `INSERT INTO bitacora_entries
		(user_id, lab_template_id, lab_instance_id, entry_type, title, content, tools_used, commands_executed, phase)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
		userID, c.LabTemplateID, c.LabInstanceID, entryType, *c.Title, *c.Content, tools, cmds, phase)
	if err != nil {
		return nil, err
	}
	return &e, nil
}

// AutoLogFlagCapture is called by the flags module after a correct submission.
func (s *Service) AutoLogFlagCapture(ctx context.Context, userID, templateID, instanceID, flag string, points int) error {
	title := fmt.Sprintf("🏴 Flag Captured — %d pts", points)
	content := fmt.Sprintf("Flag capturada exitosamente.\n\n**Puntos:** %d\n**Flag:** `%s`", points, flag)
	typ, phase := TypeFlagCaptured, PhaseAccess
	_, err := s.Create(ctx, userID, CreateEntry{
		LabTemplateID: &templateID, LabInstanceID: &instanceID,
		EntryType: &typ, Title: &title, Content: &content, Phase: &phase,
	})
	return err
}

func (s *Service) attachTemplates(ctx context.Context, entries []models.BitacoraEntry) error {
	ids := map[string]bool{}
	for _, e := range entries {
		if e.LabTemplateID != nil {
			ids[*e.LabTemplateID] = true
		}
	}
	if len(ids) == 0 {
		return nil
	}
	list := make([]string, 0, len(ids))
	for id := range ids {
		list = append(list, id)
	}
	var tpls []models.LabTemplate
	if err := s.db.SelectContext(ctx, &tpls, `SELECT * FROM lab_templates WHERE id::text = ANY($1)`, list); err != nil {
		return err
	}
	byID := map[string]*models.LabTemplate{}
	for i := range tpls {
		byID[tpls[i].ID] = &tpls[i]
	}
	for i := range entries {
		if entries[i].LabTemplateID != nil {
			entries[i].LabTemplate = byID[*entries[i].LabTemplateID]
		}
	}
	return nil
}

func (s *Service) List(ctx context.Context, userID, labID string, limit int) ([]models.BitacoraEntry, error) {
	entries := []models.BitacoraEntry{}
	q := `SELECT * FROM bitacora_entries WHERE user_id = $1`
	args := []any{userID}
	if labID != "" {
		q += ` AND lab_template_id::text = $2`
		args = append(args, labID)
	}
	q += fmt.Sprintf(` ORDER BY created_at DESC LIMIT %d`, limit)
	if err := s.db.SelectContext(ctx, &entries, q, args...); err != nil {
		return nil, err
	}
	return entries, s.attachTemplates(ctx, entries)
}

func (s *Service) Get(ctx context.Context, userID, id string) (*models.BitacoraEntry, error) {
	var e models.BitacoraEntry
	err := s.db.GetContext(ctx, &e, `SELECT * FROM bitacora_entries WHERE id::text = $1 AND user_id = $2`, id, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Bitácora entry not found")
	}
	if err != nil {
		return nil, err
	}
	list := []models.BitacoraEntry{e}
	if err := s.attachTemplates(ctx, list); err != nil {
		return nil, err
	}
	return &list[0], nil
}

func (s *Service) Update(ctx context.Context, userID, id string, c CreateEntry) (*models.BitacoraEntry, error) {
	e, err := s.Get(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	if c.LabTemplateID != nil {
		e.LabTemplateID = c.LabTemplateID
	}
	if c.LabInstanceID != nil {
		e.LabInstanceID = c.LabInstanceID
	}
	if c.EntryType != nil {
		if !validTypes[*c.EntryType] {
			return nil, httpx.BadRequest("invalid entry_type")
		}
		e.EntryType = *c.EntryType
	}
	if c.Title != nil {
		e.Title = *c.Title
	}
	if c.Content != nil {
		e.Content = *c.Content
	}
	if c.ToolsUsed != nil {
		e.ToolsUsed = *c.ToolsUsed
	}
	if c.CommandsExecuted != nil {
		e.CommandsExecuted = *c.CommandsExecuted
	}
	if c.Phase != nil {
		if !validPhases[*c.Phase] {
			return nil, httpx.BadRequest("invalid phase")
		}
		e.Phase = *c.Phase
	}
	_, err = s.db.ExecContext(ctx, `UPDATE bitacora_entries SET lab_template_id=$2, lab_instance_id=$3, entry_type=$4,
		title=$5, content=$6, tools_used=$7, commands_executed=$8, phase=$9, updated_at=now() WHERE id::text=$1`,
		e.ID, e.LabTemplateID, e.LabInstanceID, e.EntryType, e.Title, e.Content, e.ToolsUsed, e.CommandsExecuted, e.Phase)
	if err != nil {
		return nil, err
	}
	return s.Get(ctx, userID, id)
}

func (s *Service) Delete(ctx context.Context, userID, id string) error {
	if _, err := s.Get(ctx, userID, id); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM bitacora_entries WHERE id::text = $1`, id)
	return err
}

func (s *Service) Export(ctx context.Context, userID string) (*Export, error) {
	entries := []models.BitacoraEntry{}
	if err := s.db.SelectContext(ctx, &entries,
		`SELECT * FROM bitacora_entries WHERE user_id = $1 ORDER BY created_at ASC`, userID); err != nil {
		return nil, err
	}
	if err := s.attachTemplates(ctx, entries); err != nil {
		return nil, err
	}
	flags := 0
	labs := map[string]bool{}
	tools := []string{}
	seenTool := map[string]bool{}
	phases := []string{}
	seenPhase := map[string]bool{}
	for _, e := range entries {
		if e.EntryType == TypeFlagCaptured {
			flags++
		}
		if e.LabTemplateID != nil {
			labs[*e.LabTemplateID] = true
		}
		for _, t := range e.ToolsUsed {
			if !seenTool[t] {
				seenTool[t] = true
				tools = append(tools, t)
			}
		}
		if !seenPhase[e.Phase] {
			seenPhase[e.Phase] = true
			phases = append(phases, e.Phase)
		}
	}
	return &Export{
		UserID: userID, ExportedAt: time.Now().UTC().Format(time.RFC3339Nano), Entries: entries,
		Stats:    Stats{TotalEntries: len(entries), FlagsCaptured: flags, LabsAttempted: len(labs), ToolsUsed: tools, PhasesCovered: phases},
		Markdown: buildMarkdown(entries),
	}, nil
}

var phaseIcons = map[string]string{"reconnaissance": "🔍", "scanning": "📡", "gaining_access": "🎯", "maintaining_access": "🔒", "covering_tracks": "🧹"}
var typeIcons = map[string]string{"note": "📝", "flag_captured": "🏴", "tool_used": "🔧", "recon": "🔍", "exploit": "💉", "privesc": "👑", "custom": "⚡"}

func buildMarkdown(entries []models.BitacoraEntry) string {
	var b strings.Builder
	b.WriteString("# 📓 Bitácora de Pentesting\n\n")
	fmt.Fprintf(&b, "> Exportado: %s\n\n---\n\n", time.Now().Format("2006-01-02 15:04:05"))
	order := []string{}
	byLab := map[string][]models.BitacoraEntry{}
	for _, e := range entries {
		key := "General"
		if e.LabTemplate != nil {
			key = e.LabTemplate.Name
		}
		if _, ok := byLab[key]; !ok {
			order = append(order, key)
		}
		byLab[key] = append(byLab[key], e)
	}
	for _, lab := range order {
		fmt.Fprintf(&b, "## 🖥️ %s\n\n", lab)
		for _, e := range byLab[lab] {
			fmt.Fprintf(&b, "### %s %s\n\n", orDefault(typeIcons[e.EntryType], "📝"), e.Title)
			fmt.Fprintf(&b, "- **Fase:** %s %s\n", orDefault(phaseIcons[e.Phase], "📝"), e.Phase)
			fmt.Fprintf(&b, "- **Tipo:** %s\n", e.EntryType)
			fmt.Fprintf(&b, "- **Fecha:** %s\n", e.CreatedAt.Format(time.RFC3339))
			if len(e.ToolsUsed) > 0 {
				quoted := make([]string, len(e.ToolsUsed))
				for i, t := range e.ToolsUsed {
					quoted[i] = "`" + t + "`"
				}
				fmt.Fprintf(&b, "- **Herramientas:** %s\n", strings.Join(quoted, ", "))
			}
			fmt.Fprintf(&b, "\n%s\n\n", e.Content)
			if len(e.CommandsExecuted) > 0 {
				fmt.Fprintf(&b, "```bash\n%s\n```\n\n", strings.Join(e.CommandsExecuted, "\n"))
			}
			b.WriteString("---\n\n")
		}
	}
	return b.String()
}

func orDefault(v, d string) string {
	if v == "" {
		return d
	}
	return v
}

var _ = sort.Strings

// ----- HTTP -----

type Handler struct{ svc *Service }

func NewHandler(s *Service) *Handler { return &Handler{svc: s} }

func (h *Handler) Routes(r chi.Router) {
	r.Post("/entries", httpx.H(h.create))
	r.Get("/entries", httpx.H(h.list))
	r.Get("/entries/{id}", httpx.H(h.get))
	r.Put("/entries/{id}", httpx.H(h.update))
	r.Delete("/entries/{id}", httpx.H(h.delete))
	r.Get("/export", httpx.H(h.export))
}

// create godoc
//
//	@Summary	Crear una entrada de bitácora
//	@Tags		Bitácora
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		CreateEntry	true	"Entrada"
//	@Success	201		{object}	models.BitacoraEntry
//	@Router		/bitacora/entries [post]
func (h *Handler) create(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var c CreateEntry
	if err := httpx.DecodeLoose(r, &c); err != nil {
		return err
	}
	e, err := h.svc.Create(r.Context(), u.ID, c)
	if err != nil {
		return err
	}
	return httpx.Created(w, e)
}

// list godoc
//
//	@Summary	Listar las entradas de bitácora del usuario
//	@Tags		Bitácora
//	@Security	BearerAuth
//	@Produce	json
//	@Param		labId	query		string	false	"Filtrar por plantilla de laboratorio"
//	@Param		limit	query		int		false	"Máximo de resultados"	default(100)
//	@Success	200		{array}		models.BitacoraEntry
//	@Router		/bitacora/entries [get]
func (h *Handler) list(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	limit := 100
	if l := r.URL.Query().Get("limit"); l != "" {
		n, err := strconv.Atoi(l)
		if err != nil || n < 1 {
			return httpx.BadRequest("Validation failed (numeric string is expected)")
		}
		limit = n
	}
	res, err := h.svc.List(r.Context(), u.ID, r.URL.Query().Get("labId"), limit)
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}

// get godoc
//
//	@Summary	Obtener una entrada de bitácora
//	@Tags		Bitácora
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la entrada"
//	@Success	200	{object}	models.BitacoraEntry
//	@Failure	404	{object}	httpx.ErrorBody
//	@Router		/bitacora/entries/{id} [get]
func (h *Handler) get(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	e, err := h.svc.Get(r.Context(), u.ID, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, e)
}

// update godoc
//
//	@Summary	Actualizar una entrada de bitácora
//	@Tags		Bitácora
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string		true	"ID de la entrada"
//	@Param		body	body		CreateEntry	true	"Campos a actualizar"
//	@Success	200		{object}	models.BitacoraEntry
//	@Router		/bitacora/entries/{id} [put]
func (h *Handler) update(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	var c CreateEntry
	if err := httpx.DecodeLoose(r, &c); err != nil {
		return err
	}
	e, err := h.svc.Update(r.Context(), u.ID, chi.URLParam(r, "id"), c)
	if err != nil {
		return err
	}
	return httpx.OK(w, e)
}

// delete godoc
//
//	@Summary	Eliminar una entrada de bitácora
//	@Tags		Bitácora
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID de la entrada"
//	@Success	200	{object}	map[string]string
//	@Router		/bitacora/entries/{id} [delete]
func (h *Handler) delete(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	if err := h.svc.Delete(r.Context(), u.ID, chi.URLParam(r, "id")); err != nil {
		return err
	}
	return httpx.OK(w, map[string]string{"message": "Entry deleted"})
}

// export godoc
//
//	@Summary	Exportar la bitácora completa (JSON + Markdown)
//	@Tags		Bitácora
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	Export
//	@Router		/bitacora/export [get]
func (h *Handler) export(w http.ResponseWriter, r *http.Request) error {
	u, err := httpx.MustUser(r)
	if err != nil {
		return err
	}
	e, err := h.svc.Export(r.Context(), u.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, e)
}
