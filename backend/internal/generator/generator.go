// Package generator drives the AI challenge-generation pipeline (admin only).
package generator

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	mrand "math/rand"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"
	"github.com/robfig/cron/v3"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/labstore"
	"ctf-platform/backend/internal/llm"
	"ctf-platform/backend/internal/models"
)

type GenerateOptions struct {
	Category      string
	Difficulty    string
	ChallengeType string
	CveID         string
	CustomPrompt  string
}

type solutionStep struct {
	Phase       string   `json:"phase"`
	Description string   `json:"description"`
	Commands    []string `json:"commands"`
}

type generated struct {
	Name          string            `json:"name"`
	Slug          string            `json:"slug"`
	Description   string            `json:"description"`
	Category      string            `json:"category"`
	ChallengeType string            `json:"challenge_type"`
	Difficulty    string            `json:"difficulty"`
	Points        int               `json:"points"`
	Ports         string            `json:"ports"`
	TimeLimit     int               `json:"time_limit"`
	CPU           any               `json:"cpu"`
	Memory        string            `json:"memory"`
	Flag          string            `json:"flag"`
	FlagHash      string            `json:"flag_hash"`
	Hints         []string          `json:"hints"`
	Dockerfile    string            `json:"dockerfile"`
	Files         map[string]string `json:"files"`
	Solution      *struct {
		Title        string         `json:"title"`
		AttackVector string         `json:"attack_vector"`
		Tools        []string       `json:"tools"`
		Steps        []solutionStep `json:"steps"`
		CveRefs      []string       `json:"cve_references"`
		WriteupMD    string         `json:"writeup_md"`
	} `json:"solution"`
}

type Service struct {
	db       *sqlx.DB
	llm      *llm.Client
	cve      *CveService
	labsRoot string
	store    *labstore.Store
}

func NewService(d *sqlx.DB, l *llm.Client, c *CveService, cfg *config.Config, ls *labstore.Store) *Service {
	return &Service{db: d, llm: l, cve: c, labsRoot: cfg.LabsPath, store: ls}
}

func (s *Service) Generate(ctx context.Context, o GenerateOptions) (*models.GenerationJob, error) {
	var job models.GenerationJob
	err := s.db.GetContext(ctx, &job, `INSERT INTO generation_jobs (category, challenge_type, difficulty, status)
		VALUES ($1,$2,$3,'pending') RETURNING *`, o.Category, o.ChallengeType, o.Difficulty)
	if err != nil {
		return nil, err
	}
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		if err := s.runPipeline(bg, job.ID, o); err != nil {
			slog.Error("generation pipeline failed", "job", job.ID, "err", err)
		}
	}()
	return &job, nil
}

func (s *Service) Jobs(ctx context.Context, limit int) ([]models.GenerationJob, error) {
	jobs := []models.GenerationJob{}
	err := s.db.SelectContext(ctx, &jobs, `SELECT * FROM generation_jobs ORDER BY created_at DESC LIMIT $1`, limit)
	return jobs, err
}

func (s *Service) Job(ctx context.Context, id string) (*models.GenerationJob, error) {
	var j models.GenerationJob
	err := s.db.GetContext(ctx, &j, `SELECT * FROM generation_jobs WHERE id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &j, err
}

func (s *Service) setStatus(ctx context.Context, id, status string, extra map[string]any) {
	sets := []string{"status = $2", "updated_at = now()"}
	args := []any{id, status}
	for k, v := range extra {
		args = append(args, v)
		sets = append(sets, fmt.Sprintf("%s = $%d", k, len(args)))
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE generation_jobs SET "+strings.Join(sets, ", ")+" WHERE id = $1", args...); err != nil {
		slog.Warn("job update failed", "job", id, "err", err)
	}
	slog.Info("generation job status", "job", id, "status", status)
}

func (s *Service) runPipeline(ctx context.Context, jobID string, o GenerateOptions) (err error) {
	defer func() {
		if err != nil {
			s.setStatus(ctx, jobID, "failed", map[string]any{"error": err.Error()})
		}
	}()
	s.setStatus(ctx, jobID, "researching", nil)
	var cves []CveEntry
	if o.CveID != "" {
		cves = s.cve.Search(ctx, o.CveID, 1, 365)
	} else {
		cves = s.cve.SearchByCategory(ctx, o.Category, 5, 365)
	}
	top := cves
	if len(top) > 5 {
		top = top[:5]
	}
	ctxJSON, _ := json.Marshal(top)
	s.setStatus(ctx, jobID, "researching", map[string]any{"cve_context": string(ctxJSON)})

	s.setStatus(ctx, jobID, "generating", nil)
	ch, err := s.generateWithRetry(ctx, jobID, o, cves)
	if err != nil {
		return err
	}
	s.setStatus(ctx, jobID, "validating", nil)
	if err := s.validate(ch); err != nil {
		return err
	}
	s.setStatus(ctx, jobID, "building", nil)
	if err := s.writeLabFiles(ctx, ch); err != nil {
		return err
	}
	s.setStatus(ctx, jobID, "deployed", map[string]any{"generated_slug": ch.Slug})
	slog.Info("challenge deployed", "slug", ch.Slug)
	return nil
}

func (s *Service) generateWithRetry(ctx context.Context, jobID string, o GenerateOptions, cves []CveEntry) (*generated, error) {
	bpt := GetBlueprint(o.Category, o.ChallengeType)
	const maxRetries = 3
	lastErr := ""
	for attempt := 0; attempt < maxRetries; attempt++ {
		prompt := buildPrompt(bpt, o, cves, lastErr)
		_, _ = s.db.ExecContext(ctx, `UPDATE generation_jobs SET retry_count=$2, llm_prompt=$3, updated_at=now() WHERE id=$1`, jobID, attempt, prompt)
		var ch generated
		err := s.llm.ChatJSON(ctx, llm.Options{
			Messages:    []llm.Message{{Role: "system", Content: bpt.SystemPrompt}, {Role: "user", Content: prompt}},
			Temperature: 0.8, MaxTokens: 8192,
		}, &ch, 2)
		if err == nil {
			raw, _ := json.Marshal(ch)
			_, _ = s.db.ExecContext(ctx, `UPDATE generation_jobs SET llm_response=$2, updated_at=now() WHERE id=$1`, jobID, string(raw))
			sum := sha256.Sum256([]byte(ch.Flag))
			ch.FlagHash = hex.EncodeToString(sum[:])
			ch.Slug, err = s.ensureUniqueSlug(ctx, ch.Slug)
			if err == nil {
				return &ch, nil
			}
		}
		lastErr = err.Error()
		slog.Warn("generation attempt failed", "attempt", attempt+1, "of", maxRetries, "err", lastErr)
	}
	return nil, fmt.Errorf("Generation failed after %d attempts. Last error: %s", maxRetries, lastErr)
}

func buildPrompt(b Blueprint, o GenerateOptions, cves []CveEntry, prevErr string) string {
	var p strings.Builder
	fmt.Fprintf(&p, "Generate a %s difficulty %s challenge.\n\n", strings.ToUpper(o.Difficulty), strings.ToUpper(o.Category))
	p.WriteString(b.CategoryGuidance + "\n\n")
	if len(cves) > 0 {
		p.WriteString("INSPIRATION — Recent real-world CVEs to base the challenge on:\n")
		for i, c := range cves {
			if i >= 3 {
				break
			}
			d := c.Description
			if len(d) > 200 {
				d = d[:200]
			}
			fmt.Fprintf(&p, "- %s (%s, score %v): %s\n", c.ID, c.Severity, c.Score, d)
		}
		p.WriteString("\nUse one or more of these CVEs as inspiration. The challenge should SIMULATE the vulnerability in a simplified, solvable way.\n\n")
	}
	if o.CustomPrompt != "" {
		fmt.Fprintf(&p, "ADDITIONAL INSTRUCTIONS: %s\n\n", o.CustomPrompt)
	}
	if prevErr != "" {
		fmt.Fprintf(&p, "IMPORTANT: The previous attempt failed with this error: %q. Fix this issue in your response.\n\n", prevErr)
	}
	p.WriteString("Remember: Return ONLY valid JSON following the exact schema specified. The challenge MUST be solvable.")
	return p.String()
}

var (
	slugOK  = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*[a-z0-9]$`)
	slugBad = regexp.MustCompile(`[^a-z0-9-]`)
	slugDup = regexp.MustCompile(`-+`)
	fileOK  = regexp.MustCompile(`^[a-zA-Z0-9._/\-]+$`)
)

func (s *Service) validate(c *generated) error {
	switch {
	case c.Name == "":
		return errors.New("Missing challenge name")
	case c.Slug == "":
		return errors.New("Missing challenge slug")
	case c.Flag == "":
		return errors.New("Missing flag")
	case c.Dockerfile == "":
		return errors.New("Missing Dockerfile")
	case c.Files == nil || c.Files["app.py"] == "":
		return errors.New("Missing app.py in files")
	case c.Solution == nil:
		return errors.New("Missing solution/writeup")
	}
	if !slugOK.MatchString(c.Slug) {
		c.Slug = strings.Trim(slugDup.ReplaceAllString(slugBad.ReplaceAllString(strings.ToLower(c.Slug), "-"), "-"), "-")
	}
	if !strings.HasPrefix(c.Flag, "CTF{") || !strings.HasSuffix(c.Flag, "}") {
		return fmt.Errorf("Invalid flag format: %s", c.Flag)
	}
	for name := range c.Files {
		if name == "" || filepath.IsAbs(name) || strings.HasPrefix(name, "/") || strings.HasPrefix(name, "\\") || strings.Contains(name, "..") {
			return fmt.Errorf("Unsafe file path: %s", name)
		}
		if !fileOK.MatchString(name) {
			return fmt.Errorf("Invalid file path characters: %s", name)
		}
	}
	slog.Info("validation passed", "slug", c.Slug)
	return nil
}

func (s *Service) ensureUniqueSlug(ctx context.Context, slug string) (string, error) {
	candidate := slug
	for i := 0; i < 10; i++ {
		var exists bool
		if err := s.db.GetContext(ctx, &exists, `SELECT EXISTS(SELECT 1 FROM lab_templates WHERE docker_image = $1)`, candidate); err != nil {
			return "", err
		}
		_, statErr := os.Stat(filepath.Join(s.labsRoot, candidate))
		inStore := false
		if s.store != nil {
			var err error
			if inStore, err = s.store.Exists(ctx, candidate); err != nil {
				return "", err
			}
		}
		if !exists && statErr != nil && !inStore {
			return candidate, nil
		}
		rb := make([]byte, 2)
		_, _ = rand.Read(rb)
		suffix := strconv.FormatInt(time.Now().UnixMilli(), 36)
		if len(suffix) > 4 {
			suffix = suffix[len(suffix)-4:]
		}
		candidate = fmt.Sprintf("%s-%s%s", slug, suffix, hex.EncodeToString(rb))
	}
	return "", fmt.Errorf("Could not generate unique slug for %s", slug)
}

// writeLabFiles publishes the generated lab to the object store and materialises it in LABS_PATH,
// where the scanner registers it at the next backend start.
func (s *Service) writeLabFiles(ctx context.Context, c *generated) error {
	if s.store == nil {
		return errors.New("generator: no lab store configured")
	}
	files := []labstore.File{{Path: "Dockerfile", Data: []byte(c.Dockerfile)}}
	for name, content := range c.Files {
		files = append(files, labstore.File{Path: name, Data: []byte(content)})
	}
	if c.Solution != nil {
		files = append(files, labstore.File{Path: "SOLUTION.md", Data: []byte(solutionMarkdown(c))})
	}
	if len(c.Hints) > 0 {
		b, _ := json.MarshalIndent(c.Hints, "", "  ")
		files = append(files, labstore.File{Path: "HINTS.json", Data: b})
	}
	if _, err := s.store.Publish(ctx, c.Slug, files); err != nil {
		return fmt.Errorf("publishing generated lab %s: %w", c.Slug, err)
	}
	if err := s.store.Materialize(ctx, c.Slug); err != nil {
		return err
	}
	slog.Info("lab files published", "lab", c.Slug)
	return nil
}

func solutionMarkdown(c *generated) string {
	sol := c.Solution
	var b strings.Builder
	fmt.Fprintf(&b, "# %s\n\n> Generado automáticamente por IA — verificar antes de usar\n\n", sol.Title)
	fmt.Fprintf(&b, "## Vector de Ataque\n\n%s\n\n## Herramientas Necesarias\n\n", sol.AttackVector)
	for _, t := range sol.Tools {
		fmt.Fprintf(&b, "- `%s`\n", t)
	}
	b.WriteString("\n## Pasos\n\n")
	for _, st := range sol.Steps {
		phase := st.Phase
		if phase != "" {
			phase = strings.ToUpper(phase[:1]) + phase[1:]
		}
		fmt.Fprintf(&b, "### %s\n\n%s\n\n", phase, st.Description)
		if len(st.Commands) > 0 {
			fmt.Fprintf(&b, "```bash\n%s\n```\n\n", strings.Join(st.Commands, "\n"))
		}
	}
	if len(sol.CveRefs) > 0 {
		b.WriteString("## CVEs Relacionados\n\n")
		for _, c := range sol.CveRefs {
			fmt.Fprintf(&b, "- %s\n", c)
		}
		b.WriteString("\n")
	}
	fmt.Fprintf(&b, "## Flag\n\n`%s`\n\n", c.Flag)
	if sol.WriteupMD != "" {
		fmt.Fprintf(&b, "## Writeup Detallado\n\n%s\n", sol.WriteupMD)
	}
	return b.String()
}

// ScheduleAuto registers the optional AUTO_GENERATE_CRON job.
func (s *Service) ScheduleAuto(spec string) (*cron.Cron, error) {
	if spec == "" {
		return nil, nil
	}
	parser := cron.NewParser(cron.SecondOptional | cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow)
	c := cron.New(cron.WithParser(parser))
	_, err := c.AddFunc(spec, func() {
		ctx := context.Background()
		slog.Info("=== Auto-generation triggered ===")
		cats := Categories()
		minCat, minCount := cats[0], int(^uint(0)>>1)
		for _, cat := range cats {
			var n int
			if err := s.db.GetContext(ctx, &n, `SELECT COUNT(*) FROM lab_templates WHERE category = $1 AND is_active = true`, cat); err != nil {
				continue
			}
			if n < minCount {
				minCat, minCount = cat, n
			}
		}
		diffs := []string{"easy", "medium", "hard"}
		d := diffs[mrand.Intn(len(diffs))]
		slog.Info("auto-generating", "category", minCat, "existing", minCount, "difficulty", d)
		if _, err := s.Generate(ctx, GenerateOptions{Category: minCat, Difficulty: d, ChallengeType: "ctf"}); err != nil {
			slog.Error("auto-generation failed", "err", err)
		}
	})
	if err != nil {
		return nil, err
	}
	c.Start()
	return c, nil
}

// ----- HTTP -----

type GenerateRequest struct {
	Category      string  `json:"category" validate:"required" enums:"web,crypto,forensics,reversing,pwn,misc,network,cloud,osint,ai-ml,prompt-injection,ics-iot" example:"web"`
	Difficulty    string  `json:"difficulty" validate:"required,oneof=easy medium hard insane" enums:"easy,medium,hard,insane" example:"medium"`
	ChallengeType *string `json:"challengeType" validate:"omitempty,oneof=ctf machine" enums:"ctf,machine,koth" example:"ctf"`
	CveID         *string `json:"cveId" example:"CVE-2024-1234"`
	CustomPrompt  *string `json:"customPrompt" example:"Make it about a banking application"`
}

type ChatTurn struct {
	Role    string `json:"role" validate:"required,oneof=user assistant" enums:"user,assistant"`
	Content string `json:"content" validate:"required"`
}

type ChatRequest struct {
	Message      string     `json:"message" validate:"required" example:"Genera un reto KoTH web-machine hard con SSRF + privesc."`
	History      []ChatTurn `json:"history" validate:"omitempty,dive"`
	AutoGenerate bool       `json:"autoGenerate" example:"true"`
}

type SuggestedGeneration struct {
	Category      string  `json:"category"`
	Difficulty    string  `json:"difficulty"`
	ChallengeType string  `json:"challengeType"`
	CveID         *string `json:"cveId,omitempty"`
	CustomPrompt  *string `json:"customPrompt,omitempty"`
}

type ChatResponse struct {
	Reply               string                `json:"reply"`
	Action              string                `json:"action"`
	SuggestedGeneration SuggestedGeneration   `json:"suggested_generation"`
	Job                 *models.GenerationJob `json:"job"`
}

type CategoriesResponse struct {
	CTF          []string `json:"ctf"`
	Machine      []string `json:"machine"`
	Difficulties []string `json:"difficulties"`
	Formats      []string `json:"formats"`
}

type Handler struct {
	svc *Service
	cve *CveService
	llm *llm.Client
}

func NewHandler(s *Service, c *CveService, l *llm.Client) *Handler {
	return &Handler{svc: s, cve: c, llm: l}
}

func (h *Handler) Routes(r chi.Router) {
	r.Post("/ctf", httpx.H(h.gen("ctf")))
	r.Post("/machine", httpx.H(h.gen("machine")))
	r.Post("/koth", httpx.H(h.gen("koth")))
	r.Post("/chat", httpx.H(h.chat))
	r.Get("/jobs", httpx.H(h.jobs))
	r.Get("/jobs/{id}", httpx.H(h.job))
	r.Get("/cves", httpx.H(h.cves))
	r.Get("/categories", httpx.H(h.categories))
	r.Get("/health", httpx.H(h.health))
}

// gen godoc
//
//	@Summary	Generar un reto CTF con IA
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		GenerateRequest	true	"Parámetros de generación"
//	@Success	201		{object}	models.GenerationJob
//	@Router		/admin/generate/ctf [post]
//
// genMachine godoc
//
//	@Summary	Generar una máquina (boot2root) con IA
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		GenerateRequest	true	"Parámetros de generación"
//	@Success	201		{object}	models.GenerationJob
//	@Router		/admin/generate/machine [post]
//
// genKoth godoc
//
//	@Summary	Generar un reto King of the Hill con IA
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		GenerateRequest	true	"Parámetros de generación"
//	@Success	201		{object}	models.GenerationJob
//	@Router		/admin/generate/koth [post]
func (h *Handler) gen(typ string) httpx.Handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		var req GenerateRequest
		if err := httpx.Decode(r, &req); err != nil {
			return err
		}
		o := GenerateOptions{Category: req.Category, Difficulty: req.Difficulty, ChallengeType: typ}
		if req.CveID != nil {
			o.CveID = *req.CveID
		}
		if req.CustomPrompt != nil {
			o.CustomPrompt = *req.CustomPrompt
		}
		job, err := h.svc.Generate(r.Context(), o)
		if err != nil {
			return err
		}
		return httpx.Created(w, job)
	}
}

// chat godoc
//
//	@Summary	Chat de administración para diseñar y, opcionalmente, encolar la generación de un reto
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Accept		json
//	@Produce	json
//	@Param		body	body		ChatRequest	true	"Mensaje e historial"
//	@Success	201		{object}	ChatResponse
//	@Router		/admin/generate/chat [post]
func (h *Handler) chat(w http.ResponseWriter, r *http.Request) error {
	var req ChatRequest
	if err := httpx.Decode(r, &req); err != nil {
		return err
	}
	cats := Categories()
	sys := "You are an assistant for CTF platform admins. Help design solvable CTF and machine challenges. " +
		"Always return valid JSON with this schema exactly: " +
		`{"reply":"string","action":"none|generate","generation":{"category":"string","difficulty":"easy|medium|hard|insane","challengeType":"ctf|machine|koth","cveId":"optional","customPrompt":"optional"}}. ` +
		"Allowed CTF categories: " + strings.Join(cats, ", ") + ". " +
		"Allowed machine categories: " + strings.Join(MachineCategories, ", ") + "."
	msgs := []llm.Message{{Role: "system", Content: sys}}
	for _, t := range req.History {
		msgs = append(msgs, llm.Message{Role: t.Role, Content: t.Content})
	}
	msgs = append(msgs, llm.Message{Role: "user", Content: req.Message})

	var out struct {
		Reply      string `json:"reply"`
		Action     string `json:"action"`
		Generation *struct {
			Category      string `json:"category"`
			Difficulty    string `json:"difficulty"`
			ChallengeType string `json:"challengeType"`
			CveID         string `json:"cveId"`
			CustomPrompt  string `json:"customPrompt"`
		} `json:"generation"`
	}
	if err := h.llm.ChatJSON(r.Context(), llm.Options{Messages: msgs, Temperature: 0.4, MaxTokens: 1400}, &out, 2); err != nil {
		return err
	}
	diff, typ, cat := "medium", "ctf", ""
	var cveID, custom string
	if g := out.Generation; g != nil {
		switch g.Difficulty {
		case "easy", "medium", "hard", "insane":
			diff = g.Difficulty
		}
		if g.ChallengeType == "machine" || g.ChallengeType == "koth" {
			typ = g.ChallengeType
		}
		cat, cveID, custom = strings.TrimSpace(g.Category), g.CveID, g.CustomPrompt
	}
	if cat == "" {
		cat = "web"
		if typ == "machine" {
			cat = "boot2root"
		}
	}
	res := ChatResponse{Reply: out.Reply, Action: out.Action,
		SuggestedGeneration: SuggestedGeneration{Category: cat, Difficulty: diff, ChallengeType: typ}}
	if cveID != "" {
		res.SuggestedGeneration.CveID = &cveID
	}
	if custom != "" {
		res.SuggestedGeneration.CustomPrompt = &custom
	}
	if req.AutoGenerate && out.Action == "generate" {
		cp := custom
		if cp == "" {
			cp = req.Message
		}
		job, err := h.svc.Generate(r.Context(), GenerateOptions{Category: cat, Difficulty: diff, ChallengeType: typ, CveID: cveID, CustomPrompt: cp})
		if err != nil {
			return err
		}
		res.Job = job
	}
	return httpx.Created(w, res)
}

// jobs godoc
//
//	@Summary	Listar trabajos de generación
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Produce	json
//	@Param		limit	query		int	false	"Máximo de trabajos"	default(50)
//	@Success	200		{array}		models.GenerationJob
//	@Router		/admin/generate/jobs [get]
func (h *Handler) jobs(w http.ResponseWriter, r *http.Request) error {
	limit := 50
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			limit = n
		}
	}
	j, err := h.svc.Jobs(r.Context(), limit)
	if err != nil {
		return err
	}
	return httpx.OK(w, j)
}

// job godoc
//
//	@Summary	Obtener un trabajo de generación por ID
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Produce	json
//	@Param		id	path		string	true	"ID del trabajo"
//	@Success	200	{object}	models.GenerationJob
//	@Router		/admin/generate/jobs/{id} [get]
func (h *Handler) job(w http.ResponseWriter, r *http.Request) error {
	j, err := h.svc.Job(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, j)
}

// cves godoc
//
//	@Summary	Buscar CVEs recientes por palabra clave o categoría
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Produce	json
//	@Param		keyword		query		string	false	"Palabra clave"
//	@Param		category	query		string	false	"Categoría CTF"
//	@Param		limit		query		int		false	"Máximo de resultados"
//	@Success	200			{array}		CveEntry
//	@Router		/admin/generate/cves [get]
func (h *Handler) cves(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	limit := 0
	if v := q.Get("limit"); v != "" {
		limit, _ = strconv.Atoi(v)
	}
	switch {
	case q.Get("keyword") != "":
		if limit == 0 {
			limit = 10
		}
		return httpx.OK(w, h.cve.Search(r.Context(), q.Get("keyword"), limit, 365))
	case q.Get("category") != "":
		if limit == 0 {
			limit = 10
		}
		return httpx.OK(w, h.cve.SearchByCategory(r.Context(), q.Get("category"), limit, 365))
	}
	if limit == 0 {
		limit = 5
	}
	return httpx.OK(w, h.cve.Inspiration(r.Context(), limit))
}

// categories godoc
//
//	@Summary	Listar todas las categorías CTF disponibles
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	CategoriesResponse
//	@Router		/admin/generate/categories [get]
func (h *Handler) categories(w http.ResponseWriter, r *http.Request) error {
	return httpx.OK(w, CategoriesResponse{
		CTF: Categories(), Machine: MachineCategories,
		Difficulties: []string{"easy", "medium", "hard", "insane"},
		Formats:      []string{"jeopardy", "koth", "machine"},
	})
}

// health godoc
//
//	@Summary	Comprobar la conexión con el proveedor LLM
//	@Tags		Generator (Admin)
//	@Security	BearerAuth
//	@Produce	json
//	@Success	200	{object}	llm.Health
//	@Router		/admin/generate/health [get]
func (h *Handler) health(w http.ResponseWriter, r *http.Request) error {
	return httpx.OK(w, h.llm.Health(r.Context()))
}
