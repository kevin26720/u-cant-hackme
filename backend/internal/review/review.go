// Package review submits challenge bundles to the RabbitMQ review worker
// (DeepSeek) and publishes approved challenges.
package review

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	amqp "github.com/rabbitmq/amqp091-go"
	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
	"unicode"

	"ctf-platform/backend/internal/community"
	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/labs"
	"ctf-platform/backend/internal/labstore"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/storage"
)

const (
	requestQueue   = "review_requests"
	eventsExchange = "review_events"
	timeout        = 180 * time.Second
	maxPackage     = 20 * 1024 * 1024
)

type File struct {
	Name     string
	MimeType string
	Data     []byte
}

// Request is the (form-encoded) submission metadata.
type Request struct {
	Name           string  `json:"name"`
	Description    *string `json:"description"`
	DockerImage    string  `json:"docker_image"`
	DockerContext  *string `json:"docker_context"`
	Difficulty     string  `json:"difficulty"`
	MaxTimeMinutes int     `json:"max_time_minutes"`
	CPULimit       float64 `json:"cpu_limit"`
	MemoryLimit    string  `json:"memory_limit"`
	Category       string  `json:"category"`
	DeliveryMode   string  `json:"delivery_mode"`
	Ports          string  `json:"ports"`
	Flag           string  `json:"flag"`
	Points         int     `json:"points"`
	// Icon: the map artwork the author picked (labs.ChallengeIcons); optional.
	Icon string `json:"icon"`
	// SubmittedBy: the user who uploads it; becomes the template's author. Never serialised.
	SubmittedBy *string `json:"-"`
	// RequireGuides: the upload must bring HINTS.json and SOLUTION.md (community uploads, Phase 8G).
	RequireGuides bool `json:"-"`
}

// public is the request as stored in template_reviews.request: everything but the flag.
func (r Request) public() db.JSONText {
	raw, _ := json.Marshal(r)
	var m map[string]any
	_ = json.Unmarshal(raw, &m)
	delete(m, "flag")
	return db.NewJSON(m)
}

type Service struct {
	db    *sqlx.DB
	cfg   *config.Config
	labs  *labs.Service
	flags *flags.Service
	minio *storage.Minio
	store *labstore.Store
	// launch replaces the asynchronous review in tests (nil: send it to the worker).
	launch func(jobID string, req Request, files []File)
	// running holds the cancel function of every review this process is waiting on (job id -> context.CancelFunc),
	// so Cancel can stop the wait for the worker's verdict.
	running sync.Map
}

// errCancelled is what process returns when the author cancelled the review: not a failure.
var errCancelled = errors.New("review cancelled")

func NewService(d *sqlx.DB, cfg *config.Config, l *labs.Service, f *flags.Service, m *storage.Minio, ls *labstore.Store) *Service {
	return &Service{db: d, cfg: cfg, labs: l, flags: f, minio: m, store: ls}
}

type SubmitResponse struct {
	JobID  string                 `json:"jobId"`
	Review *models.TemplateReview `json:"review"`
}

func (s *Service) Submit(ctx context.Context, req Request, files []File) (*SubmitResponse, error) {
	return s.submit(ctx, req, files, nil)
}

// submit queues a review. gate, when set, runs inside the transaction that inserts the job, after a
// per-submitter advisory lock: two concurrent uploads of the same user cannot both pass its limits.
func (s *Service) submit(ctx context.Context, req Request, files []File, gate func(context.Context, *sqlx.Tx) error) (*SubmitResponse, error) {
	files, err := expandArchives(files)
	if err != nil {
		return nil, err
	}
	if err := validateFiles(files, req.DeliveryMode != "download"); err != nil {
		return nil, err
	}
	if _, _, err := guides(files, req.RequireGuides); err != nil {
		return nil, err
	}
	jobID := uuid.NewString()
	var review models.TemplateReview
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if req.SubmittedBy != nil {
		if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext('review:' || $1))`, *req.SubmittedBy); err != nil {
			return nil, err
		}
	}
	if gate != nil {
		if err := gate(ctx, tx); err != nil {
			return nil, err
		}
	}
	err = tx.GetContext(ctx, &review, `INSERT INTO template_reviews (job_id, filename, status, stage, progress, message, findings,
		submitted_by, request)
		VALUES ($1,$2,'queued','queued',5,'Archivos recibidos; esperando al worker','[]',$3,$4) RETURNING *`,
		jobID, slug(req.Name)+".bundle.json", req.SubmittedBy, req.public())
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if s.launch != nil { // tests
		s.launch(jobID, req, files)
		return &SubmitResponse{JobID: jobID, Review: &review}, nil
	}
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), timeout+2*time.Minute)
		s.running.Store(jobID, cancel)
		defer func() {
			s.running.Delete(jobID)
			cancel()
		}()
		if err := s.process(bg, jobID, req, files); err != nil {
			if errors.Is(err, errCancelled) || errors.Is(err, context.Canceled) {
				slog.Info("review cancelled", "job", jobID) // Cancel already wrote the row
				return
			}
			slog.Error("review failed", "job", jobID, "err", err)
			s.update(bg, jobID, map[string]any{"status": "failed", "stage": "failed", "progress": 100,
				"message": "La revisión no pudo completarse", "error": err.Error()})
		}
	}()
	return &SubmitResponse{JobID: jobID, Review: &review}, nil
}

func (s *Service) InferMetadata(ctx context.Context, files []File) (map[string]any, error) {
	files, err := expandArchives(files)
	if err != nil {
		return nil, err
	}
	if err := validateFiles(files, false); err != nil {
		return nil, err
	}
	return s.requestMetadata(ctx, uuid.NewString(), files)
}

func (s *Service) Status(ctx context.Context, jobID string) (*models.TemplateReview, error) {
	var r models.TemplateReview
	err := s.db.GetContext(ctx, &r, `SELECT * FROM template_reviews WHERE job_id = $1`, jobID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Trabajo de revisión no encontrado")
	}
	return &r, err
}

type verdict struct {
	Verdict  string `json:"verdict"`
	Score    int    `json:"score"`
	Findings any    `json:"findings"`
}

func (s *Service) process(ctx context.Context, jobID string, req Request, files []File) error {
	v, err := s.requestVerdict(ctx, jobID, req, files, func(data map[string]any) {
		stage := "analyzing"
		if x, ok := data["stage"].(string); ok && x != "" {
			stage = x
		}
		progress := 10
		if x, ok := data["progress"].(float64); ok && x != 0 {
			progress = int(x)
		}
		msg := "Revisión en curso"
		if x, ok := data["message"].(string); ok && x != "" {
			msg = x
		}
		s.update(ctx, jobID, map[string]any{"status": "running", "stage": stage, "progress": progress, "message": msg})
	})
	if err != nil {
		return err
	}
	findings := db.NewJSON(v.Findings)
	if v.Verdict != "valid" {
		s.update(ctx, jobID, map[string]any{"status": "completed", "stage": "completed", "progress": 100,
			"message": "El reto no fue publicado", "verdict": v.Verdict, "score": v.Score, "findings": findings})
		return nil
	}
	// From here on the review can no longer be cancelled. The row decides, atomically, who gets there first:
	// if Cancel already marked it, nothing is published.
	if ok, err := s.beginPublishing(ctx, jobID); err != nil {
		return err
	} else if !ok {
		return errCancelled
	}

	short := jobID
	if len(short) > 8 {
		short = short[:8]
	}
	contextName := fmt.Sprintf("reviewed-%s-%s", slug(req.Name), short)
	in := labs.TemplateInput{
		Name: req.Name, Description: req.Description, Difficulty: req.Difficulty, MaxTimeMinutes: req.MaxTimeMinutes,
		CPULimit: req.CPULimit, MemoryLimit: req.MemoryLimit, Category: req.Category, Ports: req.Ports, GeneratedBy: "review",
		AuthorID: req.SubmittedBy, Icon: req.Icon,
	}
	// Phase 8G: the hints and the writeup go to the template (served only through /hints and /solution).
	hints, solution, err := guides(files, false)
	if err != nil {
		return err
	}
	in.Hints, in.SolutionMD = hints, solution
	if req.DeliveryMode == "download" {
		prefix := "challenges/" + contextName
		// Every stored file of a download challenge is a downloadable artifact: the guides stay out.
		dl := withoutGuides(files)
		stored := make([]storage.File, len(dl))
		for i, f := range dl {
			stored[i] = storage.File{Name: f.Name, ContentType: f.MimeType, Data: f.Data}
		}
		manifest, err := s.minio.PutChallenge(ctx, prefix, stored)
		if err != nil {
			return err
		}
		in.DockerImage, in.DockerContext = "static-artifact", nil
		in.DeliveryMode, in.ArtifactPrefix, in.ArtifactManifest = "download", &prefix, manifest
	} else {
		if err := s.publishFiles(ctx, contextName, files); err != nil {
			return err
		}
		in.DockerImage, in.DockerContext, in.DeliveryMode = contextName, &contextName, "container"
		// A container challenge that reads CTF_FLAG gets a new flag per container (the submitted
		// flag + a random suffix). One that does not keeps the submitted flag for everybody: making
		// it dynamic would leave the container without the flag users are asked for.
		if readsCTFFlag(files) {
			in.FlagMode, in.FlagBase = flags.ModeDynamic, &req.Flag
		}
	}
	tpl, err := s.labs.CreateTemplate(ctx, in)
	if err != nil {
		s.unpublish(ctx, in)
		return err
	}
	if _, err := s.flags.Create(ctx, tpl.ID, req.Flag, req.Points); err != nil {
		// Nobody can have used it yet: remove the half-made template and its files.
		if _, derr := s.db.ExecContext(context.WithoutCancel(ctx), `DELETE FROM lab_templates WHERE id = $1`, tpl.ID); derr != nil {
			slog.Error("review: could not remove a template without flag", "template", tpl.ID, "err", derr)
		}
		s.unpublish(ctx, in)
		return err
	}
	// Phase 15A: the Foro announces the new challenge (automatic post, credits to its creator). Best effort.
	if err := community.NewService(s.db).AnnounceChallenge(context.WithoutCancel(ctx), tpl.ID); err != nil {
		slog.Warn("review: could not announce the challenge in the Foro", "template", tpl.ID, "err", err)
	}
	s.update(ctx, jobID, map[string]any{"status": "completed", "stage": "completed", "progress": 100,
		"message": "Reto aprobado y publicado para los usuarios", "verdict": v.Verdict, "score": v.Score,
		"findings": findings, "template_id": tpl.ID})
	return nil
}

// unpublish removes the files of an approved challenge whose template could not be created, so a failed
// publication leaves no orphan in the object store or the cache (check-orphans).
func (s *Service) unpublish(ctx context.Context, in labs.TemplateInput) {
	if s.store == nil {
		return
	}
	ctx = context.WithoutCancel(ctx)
	if in.DockerContext != nil && *in.DockerContext != "" {
		if err := s.store.Remove(ctx, *in.DockerContext); err != nil {
			slog.Error("review: could not remove the files of a failed publication", "lab", *in.DockerContext, "err", err)
		}
	}
	if in.ArtifactPrefix != nil && *in.ArtifactPrefix != "" {
		if _, err := s.store.RemovePrefix(ctx, strings.TrimSuffix(*in.ArtifactPrefix, "/")+"/"); err != nil {
			slog.Error("review: could not remove the files of a failed publication", "prefix", *in.ArtifactPrefix, "err", err)
		}
	}
}

// guides reads the HINTS.json (a JSON array of strings) and SOLUTION.md at the root of an upload.
// A HINTS.json that is not such an array is refused; with require, both files must be present and
// non-empty (community uploads). Blank hints are dropped.
func guides(files []File, require bool) (db.HintList, *string, error) {
	var hints db.HintList
	var solution *string
	for _, f := range files {
		switch {
		case strings.EqualFold(f.Name, "HINTS.json"):
			var list []string
			if err := json.Unmarshal(f.Data, &list); err != nil {
				return nil, nil, httpx.BadRequest("HINTS.json debe ser un array JSON de textos (las pistas, en orden)")
			}
			hints = db.HintList{}
			for _, h := range list {
				if h = strings.TrimSpace(h); h != "" {
					hints = append(hints, h)
				}
			}
		case strings.EqualFold(f.Name, "SOLUTION.md"):
			if strings.TrimSpace(string(f.Data)) != "" {
				s := string(f.Data)
				solution = &s
			}
		}
	}
	if require && (len(hints) == 0 || solution == nil) {
		return nil, nil, httpx.BadRequest("Los retos de la comunidad deben incluir HINTS.json (array con al menos una pista) " +
			"y SOLUTION.md (la guía de resolución) en la raíz del paquete")
	}
	return hints, solution, nil
}

// withoutGuides drops HINTS.json and SOLUTION.md (root only, like docker.IsGuideFile).
func withoutGuides(files []File) []File {
	out := make([]File, 0, len(files))
	for _, f := range files {
		if !docker.IsGuideFile(f.Name) {
			out = append(out, f)
		}
	}
	return out
}

// readsCTFFlag reports whether any uploaded file mentions the CTF_FLAG variable (Dockerfile,
// entrypoint or source), i.e. the challenge was written to receive a per-container flag.
func readsCTFFlag(files []File) bool {
	for _, f := range files {
		if bytes.Contains(f.Data, []byte("CTF_FLAG")) {
			return true
		}
	}
	return false
}

// beginPublishing moves a live review to the "publishing" stage and reports whether it did: false means it was
// cancelled meanwhile (Cancel refuses to act on a review in this stage, so the two never overlap).
func (s *Service) beginPublishing(ctx context.Context, jobID string) (bool, error) {
	res, err := s.db.ExecContext(ctx, `UPDATE template_reviews SET status = 'running', stage = 'publishing', progress = 95,
		message = 'Publicando archivos y creando el reto', updated_at = now()
		WHERE job_id = $1 AND status IN ('queued','running')`, jobID)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// Cancel stops a review that is still queued or running: only its author or an admin (anyone else gets 404, like
// JobFor). The row becomes "cancelled" (it stops counting as in progress, so the author can upload again; the
// daily limit still counts it, since the AI review was requested), and the wait for the worker is aborted, so
// nothing is published afterwards. Cancelling twice is harmless. A review that already finished, or is
// publishing, answers 409. The action is written to audit_logs as "review.cancel".
func (s *Service) Cancel(ctx context.Context, u httpx.User, jobID string) (*models.TemplateReview, error) {
	if _, err := s.JobFor(ctx, u, jobID); err != nil {
		return nil, err
	}
	var r models.TemplateReview
	err := s.db.GetContext(ctx, &r, `UPDATE template_reviews SET status = 'cancelled', stage = 'cancelled',
		message = 'Revisión cancelada', error = NULL, updated_at = now()
		WHERE job_id = $1 AND status IN ('queued','running') AND stage <> 'publishing' RETURNING *`, jobID)
	if errors.Is(err, sql.ErrNoRows) {
		cur, serr := s.Status(ctx, jobID)
		if serr != nil {
			return nil, serr
		}
		switch {
		case cur.Status == "cancelled":
			return cur, nil
		case cur.Stage == "publishing" && cur.Status == "running":
			return nil, httpx.Conflict("El reto ya se está publicando: no se puede cancelar")
		default:
			return nil, httpx.Conflict("La revisión ya terminó")
		}
	}
	if err != nil {
		return nil, err
	}
	if fn, ok := s.running.LoadAndDelete(jobID); ok {
		fn.(context.CancelFunc)()
	}
	if _, aerr := s.db.ExecContext(context.WithoutCancel(ctx), `INSERT INTO audit_logs (user_id, action, metadata, actor_role, module, status)
		VALUES ($1, 'review.cancel', $2, (SELECT role::text FROM users WHERE id = $1), 'retos', 200)`,
		u.ID, db.NewJSON(map[string]any{"job_id": jobID})); aerr != nil {
		slog.Error("audit log failed", "action", "review.cancel", "err", aerr)
	}
	return &r, nil
}

var allowedUpdate = map[string]bool{"status": true, "stage": true, "progress": true, "message": true, "error": true,
	"verdict": true, "score": true, "findings": true, "template_id": true}

func (s *Service) update(ctx context.Context, jobID string, patch map[string]any) {
	sets := []string{"updated_at = now()"}
	args := []any{jobID}
	for k, v := range patch {
		if !allowedUpdate[k] {
			continue
		}
		args = append(args, v)
		sets = append(sets, fmt.Sprintf("%s = $%d", k, len(args)))
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE template_reviews SET "+strings.Join(sets, ", ")+" WHERE job_id = $1 AND status <> 'cancelled'", args...); err != nil {
		slog.Warn("review update failed", "job", jobID, "err", err)
	}
}

// ----- artifact building -----

func (s *Service) artifact(req Request, files []File) map[string]any {
	port := 80
	first := strings.Split(orDefault(req.Ports, "80"), ",")[0]
	if n, err := strconv.Atoi(strings.TrimSpace(first)); err == nil && n != 0 {
		port = n
	}
	desc := ""
	if req.Description != nil {
		desc = *req.Description
	}
	return map[string]any{
		"domain": orDefault(req.Category, "web"), "delivery_mode": orDefault(req.DeliveryMode, "container"),
		"name": req.Name, "description": desc, "port": port, "docker_image": req.DockerImage,
		"difficulty": req.Difficulty, "max_time_minutes": req.MaxTimeMinutes, "files": fileArtifact(files), "require_guides": req.RequireGuides,
	}
}

func fileArtifact(files []File) []map[string]any {
	included := 0
	const limit = 2 * 1024 * 1024
	out := make([]map[string]any, 0, len(files))
	for _, f := range files {
		binary := bytes.IndexByte(f.Data, 0) >= 0
		entry := map[string]any{"path": mustSafe(f.Name), "mime_type": f.MimeType, "size": len(f.Data), "binary": binary}
		if !binary && included < limit {
			chunk := f.Data
			if len(chunk) > limit-included {
				chunk = chunk[:limit-included]
			}
			entry["content"] = strings.ToValidUTF8(string(chunk), "�")
			included += len(chunk)
		}
		out = append(out, entry)
	}
	return out
}

// ----- RabbitMQ RPC -----

type rpcEvent struct {
	Event string         `json:"event"`
	Data  map[string]any `json:"data"`
}

// roundTrip publishes `msg` on the request queue and consumes this job's events
// until `done` returns a result (or the timeout / an error event fires).
func (s *Service) roundTrip(ctx context.Context, jobID string, msg map[string]any, handle func(rpcEvent) (any, bool, error)) (any, error) {
	conn, err := amqp.Dial(s.cfg.RabbitMQURL)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		return nil, err
	}
	defer ch.Close()

	if err := ch.ExchangeDeclare(eventsExchange, "topic", true, false, false, false, nil); err != nil {
		return nil, err
	}
	q, err := ch.QueueDeclare("", false, true, true, false, nil)
	if err != nil {
		return nil, err
	}
	if err := ch.QueueBind(q.Name, "job."+jobID, eventsExchange, false, nil); err != nil {
		return nil, err
	}
	if _, err := ch.QueueDeclare(requestQueue, true, false, false, false, nil); err != nil {
		return nil, err
	}
	deliveries, err := ch.Consume(q.Name, "", true, true, false, false, nil)
	if err != nil {
		return nil, err
	}
	body, _ := json.Marshal(msg)
	if err := ch.PublishWithContext(ctx, "", requestQueue, false, false, amqp.Publishing{
		ContentType: "application/json", DeliveryMode: amqp.Persistent, Body: body,
	}); err != nil {
		return nil, err
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-timer.C:
			return nil, httpx.Timeout("El worker no respondió a tiempo")
		case d, ok := <-deliveries:
			if !ok {
				return nil, errors.New("rabbitmq channel closed")
			}
			var ev rpcEvent
			if err := json.Unmarshal(d.Body, &ev); err != nil {
				return nil, err
			}
			if ev.Event == "error" {
				m := "Error del worker"
				if x, ok := ev.Data["message"].(string); ok && x != "" {
					m = x
				}
				return nil, errors.New(m)
			}
			res, done, err := handle(ev)
			if err != nil {
				return nil, err
			}
			if done {
				return res, nil
			}
		}
	}
}

func (s *Service) requestMetadata(ctx context.Context, jobID string, files []File) (map[string]any, error) {
	inline, _ := json.MarshalIndent(map[string]any{"files": fileArtifact(files)}, "", "  ")
	res, err := s.roundTrip(ctx, jobID, map[string]any{
		"kind": "metadata", "job_id": jobID, "filename": "metadata.bundle.json", "inline_content": string(inline),
	}, func(ev rpcEvent) (any, bool, error) {
		if ev.Event == "metadata" {
			if ev.Data == nil {
				return map[string]any{}, true, nil
			}
			return ev.Data, true, nil
		}
		return nil, false, nil
	})
	if err != nil {
		if he, ok := err.(*httpx.Error); ok && he.Status == 408 {
			return nil, httpx.Timeout("El autocompletado no respondió a tiempo")
		}
		return nil, err
	}
	return res.(map[string]any), nil
}

func (s *Service) requestVerdict(ctx context.Context, jobID string, req Request, files []File, onProgress func(map[string]any)) (*verdict, error) {
	inline, _ := json.MarshalIndent(s.artifact(req, files), "", "  ")
	res, err := s.roundTrip(ctx, jobID, map[string]any{
		"job_id": jobID, "filename": slug(req.Name) + ".bundle.json", "inline_content": string(inline),
	}, func(ev rpcEvent) (any, bool, error) {
		switch ev.Event {
		case "progress":
			onProgress(ev.Data)
		case "verdict":
			raw, _ := json.Marshal(ev.Data)
			var v verdict
			if err := json.Unmarshal(raw, &v); err != nil {
				return nil, false, err
			}
			return &v, true, nil
		}
		return nil, false, nil
	})
	if err != nil {
		return nil, err
	}
	return res.(*verdict), nil
}

// ----- files -----

func expandArchives(files []File) ([]File, error) {
	var out []File
	for _, f := range files {
		isZip := strings.HasSuffix(strings.ToLower(f.Name), ".zip") ||
			f.MimeType == "application/zip" || f.MimeType == "application/x-zip-compressed"
		if isZip {
			ex, err := extractZip(f)
			if err != nil {
				return nil, err
			}
			out = append(out, ex...)
		} else {
			out = append(out, f)
		}
	}
	if len(out) > 200 {
		return nil, httpx.BadRequest("El paquete descomprimido supera 200 archivos")
	}
	return out, nil
}

func extractZip(a File) ([]File, error) {
	zr, err := zip.NewReader(bytes.NewReader(a.Data), int64(len(a.Data)))
	if err != nil {
		return nil, httpx.BadRequest("ZIP inválido: " + a.Name)
	}
	if len(zr.File) > 200 {
		return nil, httpx.BadRequest("El ZIP supera 200 archivos")
	}
	var out []File
	total := 0
	for _, zf := range zr.File {
		if zf.FileInfo().IsDir() || strings.HasSuffix(zf.Name, "/") {
			continue
		}
		if zf.Flags&0x1 != 0 {
			return nil, httpx.BadRequest("No se admiten ZIP cifrados")
		}
		name, err := safePath(zf.Name)
		if err != nil {
			return nil, err
		}
		total += int(zf.UncompressedSize64)
		if total > maxPackage {
			return nil, httpx.BadRequest("El ZIP descomprimido supera 20 MB")
		}
		rc, err := zf.Open()
		if err != nil {
			return nil, httpx.BadRequest("Entrada ZIP inválida: " + name)
		}
		data, err := io.ReadAll(io.LimitReader(rc, int64(maxPackage)+1))
		rc.Close()
		if err != nil {
			return nil, httpx.BadRequest("Entrada ZIP inválida: " + name)
		}
		if uint64(len(data)) != zf.UncompressedSize64 {
			return nil, httpx.BadRequest("Tamaño ZIP inválido: " + name)
		}
		out = append(out, File{Name: name, MimeType: "application/octet-stream", Data: data})
	}
	if len(out) == 0 {
		return nil, httpx.BadRequest("El ZIP no contiene archivos")
	}
	root := ""
	common := true
	for i, f := range out {
		parts := strings.Split(f.Name, "/")
		if len(parts) < 2 || (i > 0 && parts[0] != root) {
			common = false
			break
		}
		root = parts[0]
	}
	if common {
		for i := range out {
			out[i].Name = out[i].Name[len(root)+1:]
		}
	}
	return out, nil
}

func validateFiles(files []File, requireDocker bool) error {
	if len(files) == 0 {
		return httpx.BadRequest("Debes adjuntar los archivos del reto")
	}
	total := 0
	hasDockerfile := false
	for _, f := range files {
		total += len(f.Data)
		if strings.ToLower(path.Base(f.Name)) == "dockerfile" {
			hasDockerfile = true
		}
		if _, err := safePath(f.Name); err != nil {
			return err
		}
	}
	if total > maxPackage {
		return httpx.BadRequest("El paquete supera 20 MB")
	}
	if requireDocker && !hasDockerfile {
		return httpx.BadRequest("Los retos desplegables en contenedor deben incluir un Dockerfile")
	}
	return nil
}

func safePath(v string) (string, error) {
	v = strings.ReplaceAll(v, "\\", "/")
	var parts []string
	for _, p := range strings.Split(strings.TrimLeft(v, "/"), "/") {
		if p == "" {
			continue
		}
		if p == ".." {
			return "", httpx.BadRequest("Ruta inválida: " + v)
		}
		parts = append(parts, p)
	}
	if len(parts) == 0 {
		return "", httpx.BadRequest("Ruta inválida: " + v)
	}
	return strings.Join(parts, "/"), nil
}

func mustSafe(v string) string {
	p, err := safePath(v)
	if err != nil {
		return v
	}
	return p
}

// publishFiles stores an approved container challenge in the object store (the source of truth)
// and materialises it in LABS_PATH. It never overwrites an existing lab.
func (s *Service) publishFiles(ctx context.Context, contextName string, files []File) error {
	if s.store == nil {
		return errors.New("review: no lab store configured")
	}
	out := make([]labstore.File, 0, len(files))
	for _, f := range files {
		rel, err := safePath(f.Name)
		if err != nil {
			return err
		}
		out = append(out, labstore.File{Path: rel, Data: f.Data})
	}
	if _, err := s.store.Publish(ctx, contextName, out); err != nil {
		return err
	}
	return s.store.Materialize(ctx, contextName)
}

var nonAlnum = regexp.MustCompile(`[^a-z0-9]+`)

func slug(v string) string {
	t := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ := transform.String(t, strings.ToLower(v))
	s = strings.Trim(nonAlnum.ReplaceAllString(s, "-"), "-")
	if len(s) > 45 {
		s = s[:45]
	}
	if s == "" {
		return "challenge"
	}
	return s
}

func orDefault(v, d string) string {
	if v == "" {
		return d
	}
	return v
}

var _ = utf8.ValidString
