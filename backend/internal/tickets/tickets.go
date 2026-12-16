// Package tickets is the support desk: players file reports from the "reportar" points of the app, admins
// triage them (priority, assignee, open/closed), answer them and keep internal notes among themselves.
// Internal notes are only ever returned by the admin routes.
package tickets

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
)

// Limits (mirrored by the form in the frontend; the server is the one that enforces them).
const (
	SubjectMin     = 5
	SubjectMax     = 100
	DescriptionMin = 20
	DescriptionMax = 1000
	ReplyMax       = 2000
	NoteMax        = 1000
	MaxImageBytes  = 2 << 20
	// MaxReports per ReportWindow per user: protects the queue from floods.
	MaxReports   = 3
	ReportWindow = 10 * time.Minute
	listLimit    = 300
)

const (
	StatusOpen   = "open"
	StatusClosed = "closed"
)

var (
	modules    = map[string]bool{"retos": true, "eventos": true, "ranking": true, "recompensas": true, "ajustes": true}
	priorities = map[string]bool{"alta": true, "media": true, "baja": true}
	// allowedImages are decided from the bytes, never from the client's file name or declared type.
	allowedImages = map[string]bool{"image/png": true, "image/jpeg": true, "image/webp": true}
)

// Service owns the tickets tables.
type Service struct{ db *sqlx.DB }

func NewService(db *sqlx.DB) *Service { return &Service{db: db} }

// Summary is one row of the admin table.
type Summary struct {
	ID          string    `db:"id" json:"id"`
	Number      int       `db:"number" json:"number"`
	Module      string    `db:"module" json:"module"`
	RefID       *string   `db:"ref_id" json:"refId"`
	RefLabel    *string   `db:"ref_label" json:"refLabel"`
	Category    string    `db:"category" json:"category"`
	Subject     string    `db:"subject" json:"subject"`
	Status      string    `db:"status" json:"status"`
	Priority    string    `db:"priority" json:"priority"`
	RequesterID string    `db:"requester_id" json:"requesterId"`
	Requester   string    `db:"requester" json:"requester"`
	AssigneeID  *string   `db:"assignee_id" json:"assigneeId"`
	Assignee    *string   `db:"assignee" json:"assignee"`
	NotesCount  int       `db:"notes_count" json:"notesCount"`
	CreatedAt   time.Time `db:"created_at" json:"createdAt"`
	UpdatedAt   time.Time `db:"updated_at" json:"updatedAt"`
}

// Message is an admin answer. The picture (if any) is served by its own route.
type Message struct {
	ID        string    `db:"id" json:"id"`
	AuthorID  string    `db:"author_id" json:"authorId"`
	Author    string    `db:"author" json:"author"`
	Body      string    `db:"body" json:"body"`
	HasImage  bool      `db:"has_image" json:"hasImage"`
	CreatedAt time.Time `db:"created_at" json:"createdAt"`
}

// Note is an internal note between admins.
type Note struct {
	ID        string    `db:"id" json:"id"`
	AuthorID  string    `db:"author_id" json:"authorId"`
	Author    string    `db:"author" json:"author"`
	Body      string    `db:"body" json:"body"`
	CreatedAt time.Time `db:"created_at" json:"createdAt"`
}

// Detail is what the management modal shows.
type Detail struct {
	Summary
	Description      string    `db:"description" json:"description"`
	Path             string    `db:"path" json:"path"`
	RequesterTickets int       `db:"requester_tickets" json:"requesterTickets"`
	Messages         []Message `db:"-" json:"messages"`
	Notes            []Note    `db:"-" json:"notes"`
}

// Mine is a ticket as its own author sees it (no notes, no priority, no assignee).
type Mine struct {
	ID          string    `db:"id" json:"id"`
	Number      int       `db:"number" json:"number"`
	Module      string    `db:"module" json:"module"`
	RefLabel    *string   `db:"ref_label" json:"refLabel"`
	Category    string    `db:"category" json:"category"`
	Subject     string    `db:"subject" json:"subject"`
	Description string    `db:"description" json:"description"`
	Status      string    `db:"status" json:"status"`
	CreatedAt   time.Time `db:"created_at" json:"createdAt"`
	UpdatedAt   time.Time `db:"updated_at" json:"updatedAt"`
	// ReplyCount is how many admin answers there are; Unread says some of them were never opened by the player.
	ReplyCount int       `db:"reply_count" json:"replyCount"`
	Unread     bool      `db:"unread" json:"unread"`
	Replies    []Message `db:"-" json:"replies"`
}

// mineSQL is a player's ticket row with its answer counters.
const mineSQL = `
	SELECT t.id::text AS id, t.number, t.module, t.ref_label, t.category, t.subject, t.description, t.status,
		t.created_at, t.updated_at,
		(SELECT COUNT(*)::int FROM ticket_messages m WHERE m.ticket_id = t.id) AS reply_count,
		EXISTS (SELECT 1 FROM ticket_messages m WHERE m.ticket_id = t.id
			AND m.created_at > COALESCE(t.user_seen_at, '-infinity'::timestamptz)) AS unread
	FROM tickets t`

// CreateInput is what the "reportar" form sends.
type CreateInput struct {
	Module      string `json:"module" validate:"required,max=20"`
	RefID       string `json:"refId" validate:"max=100"`
	RefLabel    string `json:"refLabel" validate:"max=200"`
	Category    string `json:"category" validate:"required,max=30"`
	Subject     string `json:"subject" validate:"required,max=400"`
	Description string `json:"description" validate:"required,max=4000"`
	Path        string `json:"path" validate:"max=200"`
}

const summarySQL = `
	SELECT t.id::text AS id, t.number, t.module, t.ref_id, t.ref_label, t.category, t.subject, t.status, t.priority,
		t.user_id::text AS requester_id, COALESCE(NULLIF(trim(u.nickname), ''), u.email) AS requester,
		t.assigned_to::text AS assignee_id, COALESCE(NULLIF(trim(a.nickname), ''), a.email) AS assignee,
		(SELECT COUNT(*)::int FROM ticket_notes n WHERE n.ticket_id = t.id) AS notes_count,
		t.created_at, t.updated_at
	FROM tickets t JOIN users u ON u.id = t.user_id LEFT JOIN users a ON a.id = t.assigned_to`

func length(s string) int { return utf8.RuneCountInString(strings.TrimSpace(s)) }

// Create files a ticket for the player and hands it to a random active admin (until a real assignment method
// exists). Fields are trimmed and re-validated here: the form's checks are only
// a convenience. At most MaxReports per ReportWindow per player.
func (s *Service) Create(ctx context.Context, userID string, in CreateInput) (Mine, error) {
	subject, description := strings.TrimSpace(in.Subject), strings.TrimSpace(in.Description)
	switch {
	case !modules[in.Module]:
		return Mine{}, httpx.BadRequest("Origen del reporte no válido")
	case strings.TrimSpace(in.Category) == "":
		return Mine{}, httpx.BadRequest("Elige el tipo de incidencia")
	case length(subject) < SubjectMin || length(subject) > SubjectMax:
		return Mine{}, httpx.BadRequest("El asunto debe tener entre 5 y 100 caracteres")
	case length(description) < DescriptionMin || length(description) > DescriptionMax:
		return Mine{}, httpx.BadRequest("La descripción debe tener entre 20 y 1000 caracteres")
	}
	var recent int
	if err := s.db.GetContext(ctx, &recent, `SELECT COUNT(*) FROM tickets WHERE user_id = $1 AND created_at > now() - ($2 * interval '1 second')`,
		userID, int(ReportWindow.Seconds())); err != nil {
		return Mine{}, err
	}
	if recent >= MaxReports {
		return Mine{}, httpx.TooManyRequests("Has enviado varios reportes seguidos. Espera unos minutos antes de enviar otro.")
	}
	var out Mine
	err := s.db.GetContext(ctx, &out, `
		INSERT INTO tickets (user_id, module, ref_id, ref_label, category, subject, description, path, assigned_to)
		VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''), $5, $6, $7, $8,
			-- random active admin, never the requester themselves; NULL when there is none
			(SELECT id FROM users WHERE role IN ('moderador','admin') AND is_active = true AND id <> $1 ORDER BY random() LIMIT 1))
		RETURNING id::text AS id, number, module, ref_label, category, subject, description, status, created_at, updated_at`,
		userID, in.Module, in.RefID, in.RefLabel, strings.TrimSpace(in.Category), subject, description, in.Path)
	out.Replies = []Message{}
	return out, err
}

// MineList is the player's own tickets, newest first.
func (s *Service) MineList(ctx context.Context, userID string) ([]Mine, error) {
	out := []Mine{}
	err := s.db.SelectContext(ctx, &out, mineSQL+` WHERE t.user_id = $1 ORDER BY t.created_at DESC LIMIT 100`, userID)
	for i := range out {
		out[i].Replies = []Message{}
	}
	return out, err
}

// MineGet is one of the player's tickets with the admins' answers (never the internal notes).
func (s *Service) MineGet(ctx context.Context, id, userID string) (Mine, error) {
	var out Mine
	err := s.db.GetContext(ctx, &out, mineSQL+` WHERE t.id::text = $1 AND t.user_id = $2`, id, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return Mine{}, httpx.NotFound("Ticket no encontrado")
	}
	if err != nil {
		return Mine{}, err
	}
	out.Replies, err = s.messages(ctx, id)
	return out, err
}

// Unread is how many of the player's tickets have an answer they have not opened yet.
func (s *Service) Unread(ctx context.Context, userID string) (int, error) {
	var n int
	err := s.db.GetContext(ctx, &n, `SELECT COUNT(*)::int FROM tickets t WHERE t.user_id = $1 AND EXISTS (
		SELECT 1 FROM ticket_messages m WHERE m.ticket_id = t.id AND m.created_at > COALESCE(t.user_seen_at, '-infinity'::timestamptz))`, userID)
	return n, err
}

// MarkSeen records that the player has read the answers of one of their own tickets.
func (s *Service) MarkSeen(ctx context.Context, id, userID string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE tickets SET user_seen_at = now() WHERE id::text = $1 AND user_id = $2`, id, userID)
	return affected(res, err)
}

// MineImage returns the picture of an answer, only when the ticket is the player's own.
func (s *Service) MineImage(ctx context.Context, ticketID, messageID, userID string) (string, []byte, error) {
	var own bool
	if err := s.db.GetContext(ctx, &own, `SELECT EXISTS (SELECT 1 FROM tickets WHERE id::text = $1 AND user_id = $2)`, ticketID, userID); err != nil {
		return "", nil, err
	}
	if !own {
		return "", nil, httpx.NotFound("Image not found")
	}
	return s.Image(ctx, ticketID, messageID)
}

// List is the admin table: newest activity first.
func (s *Service) List(ctx context.Context) ([]Summary, error) {
	out := []Summary{}
	err := s.db.SelectContext(ctx, &out, summarySQL+` ORDER BY t.updated_at DESC, t.number DESC LIMIT $1`, listLimit)
	return out, err
}

// Get is the full ticket for the management modal.
func (s *Service) Get(ctx context.Context, id string) (Detail, error) {
	var d Detail
	err := s.db.GetContext(ctx, &d, `
		SELECT x.*, t.description, t.path,
			(SELECT COUNT(*)::int FROM tickets o WHERE o.user_id = t.user_id) AS requester_tickets
		FROM (`+summarySQL+`) x JOIN tickets t ON t.id::text = x.id WHERE x.id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return Detail{}, httpx.NotFound("Ticket no encontrado")
	}
	if err != nil {
		return Detail{}, err
	}
	if d.Messages, err = s.messages(ctx, id); err != nil {
		return Detail{}, err
	}
	d.Notes = []Note{}
	err = s.db.SelectContext(ctx, &d.Notes, `
		SELECT n.id::text AS id, n.author_id::text AS author_id, COALESCE(NULLIF(trim(u.nickname), ''), u.email) AS author,
			n.body, n.created_at
		FROM ticket_notes n JOIN users u ON u.id = n.author_id WHERE n.ticket_id::text = $1 ORDER BY n.created_at`, id)
	return d, err
}

func (s *Service) messages(ctx context.Context, id string) ([]Message, error) {
	out := []Message{}
	err := s.db.SelectContext(ctx, &out, `
		SELECT m.id::text AS id, m.author_id::text AS author_id, COALESCE(NULLIF(trim(u.nickname), ''), u.email) AS author,
			m.body, (m.image_data IS NOT NULL) AS has_image, m.created_at
		FROM ticket_messages m JOIN users u ON u.id = m.author_id WHERE m.ticket_id::text = $1 ORDER BY m.created_at`, id)
	return out, err
}

// mustExist returns the ticket's status, or a 404 when it does not exist.
func (s *Service) mustExist(ctx context.Context, id string) (status string, err error) {
	err = s.db.GetContext(ctx, &status, `SELECT status FROM tickets WHERE id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", httpx.NotFound("Ticket no encontrado")
	}
	return status, err
}

// SetPriority changes the priority the admin judges the ticket to have.
func (s *Service) SetPriority(ctx context.Context, id, priority string) error {
	if !priorities[priority] {
		return httpx.BadRequest("Prioridad no válida: usa alta, media o baja")
	}
	res, err := s.db.ExecContext(ctx, `UPDATE tickets SET priority = $2, updated_at = now() WHERE id::text = $1`, id, priority)
	return affected(res, err)
}

// SetStatus closes or reopens a ticket.
func (s *Service) SetStatus(ctx context.Context, id, status string) error {
	if status != StatusOpen && status != StatusClosed {
		return httpx.BadRequest("Estado no válido: usa open o closed")
	}
	res, err := s.db.ExecContext(ctx, `UPDATE tickets SET status = $2::varchar, updated_at = now(),
		closed_at = CASE WHEN $2::varchar = 'closed' THEN now() ELSE NULL END WHERE id::text = $1`, id, status)
	return affected(res, err)
}

// Assign hands the ticket to another admin (adminID empty = nobody). Only active admins can take one.
func (s *Service) Assign(ctx context.Context, id, adminID string) error {
	var target any
	if adminID != "" {
		var ok bool
		if err := s.db.GetContext(ctx, &ok, `SELECT EXISTS (SELECT 1 FROM users WHERE id::text = $1 AND role IN ('moderador','admin') AND is_active = true)`, adminID); err != nil {
			return err
		}
		if !ok {
			return httpx.BadRequest("Solo se puede asignar a un administrador activo")
		}
		target = adminID
	}
	res, err := s.db.ExecContext(ctx, `UPDATE tickets SET assigned_to = $2::uuid, updated_at = now() WHERE id::text = $1`, id, target)
	return affected(res, err)
}

func affected(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpx.NotFound("Ticket no encontrado")
	}
	return nil
}

// Reply adds an admin answer, with an optional picture (PNG/JPEG/WEBP up to 2 MB, decided from the bytes).
// A closed ticket must be reopened first. The first answer takes an unassigned ticket for its author.
func (s *Service) Reply(ctx context.Context, id, adminID, body string, image []byte) (Message, error) {
	body = strings.TrimSpace(body)
	if n := length(body); n == 0 || n > ReplyMax {
		return Message{}, httpx.BadRequest("La respuesta debe tener entre 1 y 2000 caracteres")
	}
	var mime *string
	if len(image) > 0 {
		if len(image) > MaxImageBytes {
			return Message{}, httpx.BadRequest("La imagen supera el máximo de 2 MB")
		}
		m := http.DetectContentType(image)
		if !allowedImages[m] {
			return Message{}, httpx.BadRequest("Formato de imagen no permitido: usa PNG, JPG o WEBP")
		}
		mime = &m
	} else {
		image = nil
	}
	status, err := s.mustExist(ctx, id)
	if err != nil {
		return Message{}, err
	}
	if status == StatusClosed {
		return Message{}, httpx.BadRequest("El ticket está cerrado: reábrelo para responder")
	}
	var mid string
	err = s.db.GetContext(ctx, &mid, `
		INSERT INTO ticket_messages (ticket_id, author_id, body, image_mime, image_data)
		SELECT id, $2::uuid, $3::text, $4::varchar, $5::bytea FROM tickets WHERE id::text = $1 RETURNING id::text`, id, adminID, body, mime, image)
	if err != nil {
		return Message{}, err
	}
	if _, err := s.db.ExecContext(ctx, `UPDATE tickets SET updated_at = now(), assigned_to = COALESCE(assigned_to, $2::uuid) WHERE id::text = $1`, id, adminID); err != nil {
		return Message{}, err
	}
	msgs, err := s.messages(ctx, id)
	if err != nil {
		return Message{}, err
	}
	for _, m := range msgs {
		if m.ID == mid {
			return m, nil
		}
	}
	return Message{}, httpx.NotFound("Respuesta no encontrada")
}

// Image returns the picture of an answer.
func (s *Service) Image(ctx context.Context, ticketID, messageID string) (string, []byte, error) {
	var row struct {
		Mime *string `db:"image_mime"`
		Data []byte  `db:"image_data"`
	}
	err := s.db.GetContext(ctx, &row, `SELECT image_mime, image_data FROM ticket_messages WHERE ticket_id::text = $1 AND id::text = $2`, ticketID, messageID)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (row.Mime == nil || row.Data == nil)) {
		return "", nil, httpx.NotFound("Image not found")
	}
	if err != nil {
		return "", nil, err
	}
	return *row.Mime, row.Data, nil
}

// AddNote stores an internal note (admins only).
func (s *Service) AddNote(ctx context.Context, id, adminID, body string) (Note, error) {
	body = strings.TrimSpace(body)
	if n := length(body); n == 0 || n > NoteMax {
		return Note{}, httpx.BadRequest("La nota debe tener entre 1 y 1000 caracteres")
	}
	if _, err := s.mustExist(ctx, id); err != nil {
		return Note{}, err
	}
	var n Note
	err := s.db.GetContext(ctx, &n, `
		WITH ins AS (
			INSERT INTO ticket_notes (ticket_id, author_id, body) SELECT id, $2::uuid, $3::text FROM tickets WHERE id::text = $1
			RETURNING id, author_id, body, created_at)
		SELECT ins.id::text AS id, ins.author_id::text AS author_id, COALESCE(NULLIF(trim(u.nickname), ''), u.email) AS author,
			ins.body, ins.created_at FROM ins JOIN users u ON u.id = ins.author_id`, id, adminID, body)
	return n, err
}
