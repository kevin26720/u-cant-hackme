// Package scanner syncs lab templates from the ctf.* LABELs in /labs/*/Dockerfile.
package scanner

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
)

type meta struct {
	name, slug, description, difficulty, category, challengeType, generatedBy, osType string
	flagHash                                                                          string
	points                                                                            int
	ports                                                                             string
	timeLimit                                                                         int
	cpu                                                                               float64
	memory, contextPath                                                               string
	cveRefs, hints                                                                    []string
	// solution: SOLUTION.md of the lab (nil without one); hints come from HINTS.json, else ctf.hints
	solution *string
	// hardening (ctf.security_profile, ctf.caps, ctf.no_new_privileges, ctf.tmpfs)
	profile         string
	caps, tmpfs     []string
	noNewPrivileges bool
	// ctf.flag_base: the lab gets a new flag (this base + a random suffix) per container
	flagMode string
	flagBase *string
}

type Service struct {
	db       *sqlx.DB
	labsRoot string
}

func New(d *sqlx.DB, labsRoot string) *Service { return &Service{db: d, labsRoot: labsRoot} }

var (
	contLine = regexp.MustCompile(`\\\s*\n`)
	pairRe   = regexp.MustCompile(`(?i)(ctf\.[a-z0-9_]+)=(?:"([^"]*?)"|'([^']*?)'|(\S+))`)
	diffs    = map[string]bool{"easy": true, "medium": true, "hard": true, "insane": true}
)

func parseDockerfile(path, dir string) *meta {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	content := contLine.ReplaceAllString(string(raw), " ")
	labels := map[string]string{}
	for _, m := range pairRe.FindAllStringSubmatch(content, -1) {
		v := m[2]
		if v == "" {
			v = m[3]
		}
		if v == "" {
			v = m[4]
		}
		labels[strings.ToLower(m[1])] = v
	}
	def := func(k, d string) string {
		if v := labels[k]; v != "" {
			return v
		}
		return d
	}
	points, _ := strconv.Atoi(def("ctf.points", "0"))
	name, flagHash := labels["ctf.name"], labels["ctf.flag_hash"]
	if name == "" || flagHash == "" || points <= 0 {
		return nil
	}
	diff := strings.ToLower(def("ctf.difficulty", "easy"))
	if !diffs[diff] {
		diff = "easy"
	}
	timeLimit, _ := strconv.Atoi(def("ctf.time_limit", "60"))
	cpu, err := strconv.ParseFloat(def("ctf.cpu", "0.5"), 64)
	if err != nil {
		cpu = 0.5
	}
	m := &meta{
		name: name, slug: def("ctf.slug", dir), description: labels["ctf.description"], difficulty: diff,
		category: def("ctf.category", "misc"), challengeType: def("ctf.challenge_type", "ctf"),
		generatedBy: def("ctf.generated_by", "manual"), osType: def("ctf.os_type", "alpine"),
		flagHash: flagHash, points: points, ports: def("ctf.ports", "80"), timeLimit: timeLimit,
		cpu: cpu, memory: def("ctf.memory", "256m"), contextPath: dir,
	}
	if v := labels["ctf.cve_refs"]; v != "" {
		m.cveRefs = strings.Split(v, ",")
	}
	if v := labels["ctf.hints"]; v != "" {
		m.hints = strings.Split(v, "|")
	}
	// Phase 8G: HINTS.json (when present and valid) wins over the ctf.hints label.
	hints, solution := readGuides(filepath.Dir(path))
	if hints != nil {
		m.hints = hints
	}
	m.solution = solution
	parseHardening(m, labels, dir)
	// ctf.flag_hash stays required (it creates the template's flags row: points, progress), but a
	// lab with ctf.flag_base is "dynamic": its static flag is no longer accepted (flags.Submit).
	m.flagMode = "static"
	if b := strings.TrimSpace(labels["ctf.flag_base"]); b != "" {
		m.flagMode, m.flagBase = "dynamic", &b
	}
	return m
}

// readGuides reads a lab's HINTS.json (a JSON array of strings, in reveal order) and SOLUTION.md.
// hints is nil when HINTS.json is missing or invalid (the caller then keeps the ctf.hints label);
// blank hints are dropped. solution is nil without a non-empty SOLUTION.md.
func readGuides(dir string) (hints []string, solution *string) {
	if raw, err := os.ReadFile(filepath.Join(dir, "HINTS.json")); err == nil {
		var list []string
		if err := json.Unmarshal(raw, &list); err != nil {
			slog.Error("ignoring HINTS.json: it must be a JSON array of strings", "dir", filepath.Base(dir), "err", err)
		} else {
			hints = []string{}
			for _, h := range list {
				if h = strings.TrimSpace(h); h != "" {
					hints = append(hints, h)
				}
			}
		}
	}
	if raw, err := os.ReadFile(filepath.Join(dir, "SOLUTION.md")); err == nil {
		if s := strings.TrimSpace(string(raw)); s != "" {
			s = string(raw)
			solution = &s
		}
	}
	return hints, solution
}

// parseHardening reads the security labels. Invalid values never reach Docker: an unknown
// profile falls back to "standard", and capabilities or tmpfs paths outside the allowlist are
// dropped (the lab still loads, with a log line saying what was ignored).
func parseHardening(m *meta, labels map[string]string, dir string) {
	m.profile = strings.ToLower(strings.TrimSpace(labels["ctf.security_profile"]))
	if m.profile == "" {
		m.profile = docker.ProfileStandard
	}
	if err := docker.ValidateProfile(m.profile); err != nil {
		slog.Error("ignoring ctf.security_profile", "dir", dir, "err", err)
		m.profile = docker.ProfileStandard
	}
	m.caps = []string{}
	for _, c := range docker.NormalizeCaps(strings.Split(labels["ctf.caps"], ",")) {
		if err := docker.ValidateCaps([]string{c}); err != nil {
			slog.Error("ignoring capability", "dir", dir, "err", err)
			continue
		}
		m.caps = append(m.caps, c)
	}
	m.tmpfs = []string{}
	for _, p := range strings.Split(labels["ctf.tmpfs"], ",") {
		if p = strings.TrimSpace(p); p == "" {
			continue
		}
		if err := docker.ValidateTmpfsPath(p); err != nil {
			slog.Error("ignoring tmpfs path", "dir", dir, "err", err)
			continue
		}
		m.tmpfs = append(m.tmpfs, p)
	}
	switch strings.ToLower(strings.TrimSpace(labels["ctf.no_new_privileges"])) {
	case "false", "0", "no", "off":
		m.noNewPrivileges = false
	default:
		m.noNewPrivileges = true
	}
}

// Sync scans the labs directory and upserts templates/flags.
func (s *Service) Sync(ctx context.Context) error {
	slog.Info("=== Lab Scanner: scanning Dockerfiles ===")
	entries, err := os.ReadDir(s.labsRoot)
	if err != nil {
		slog.Warn("labs root not found", "path", s.labsRoot)
		return nil
	}
	scanned := map[string]bool{}
	for _, e := range entries {
		if e.IsDir() && strings.HasPrefix(e.Name(), "reviewed-") {
			// Uploaded challenges are not scanner-managed, but their guides live with their files.
			if err := s.syncReviewedGuides(ctx, e.Name()); err != nil {
				slog.Error("guides of an uploaded lab not loaded", "dir", e.Name(), "err", err)
			}
			continue
		}
		if !e.IsDir() {
			continue
		}
		df := filepath.Join(s.labsRoot, e.Name(), "Dockerfile")
		if _, err := os.Stat(df); err != nil {
			continue
		}
		m := parseDockerfile(df, e.Name())
		if m == nil {
			slog.Warn("skipping lab: missing ctf.* labels", "dir", e.Name())
			continue
		}
		deleted, err := s.upsert(ctx, m)
		if err != nil {
			slog.Error("lab upsert failed", "slug", m.slug, "err", err)
			continue
		}
		if deleted {
			slog.Warn("skipping deleted lab: an admin deleted its template (remove the folder from labs/)", "slug", m.slug)
			continue
		}
		scanned[m.slug] = true
		slog.Info("loaded lab", "slug", m.slug, "difficulty", m.difficulty, "points", m.points)
	}
	type row struct {
		ID            string  `db:"id"`
		DockerImage   string  `db:"docker_image"`
		DockerContext *string `db:"docker_context"`
		GeneratedBy   string  `db:"generated_by"`
		IsActive      bool    `db:"is_active"`
	}
	var all []row
	// Deleted rows are already inactive and must not be touched.
	if err := s.db.SelectContext(ctx, &all, `SELECT id, docker_image, docker_context, generated_by, is_active FROM lab_templates
		WHERE deleted_at IS NULL`); err != nil {
		return err
	}
	for _, t := range all {
		if t.DockerContext != nil && *t.DockerContext != "" && t.GeneratedBy != "review" && !scanned[t.DockerImage] && t.IsActive {
			slog.Info("deactivating removed lab", "image", t.DockerImage)
			if _, err := s.db.ExecContext(ctx, `UPDATE lab_templates SET is_active = false WHERE id = $1`, t.ID); err != nil {
				return err
			}
		}
	}
	slog.Info("=== Lab Scanner complete ===", "challenges", len(scanned))
	return nil
}

// syncReviewedGuides loads HINTS.json / SOLUTION.md of an uploaded (reviewed-*) container lab into its
// template. Only the guide columns are touched (the rest belongs to the review and the admin), and only
// with what the folder has: a missing file leaves the column as the review stored it.
func (s *Service) syncReviewedGuides(ctx context.Context, dir string) error {
	hints, solution := readGuides(filepath.Join(s.labsRoot, dir))
	if hints == nil && solution == nil {
		return nil
	}
	var hl any // NULL keeps the column
	if hints != nil {
		hl = db.HintList(hints)
	}
	_, err := s.db.ExecContext(ctx, `UPDATE lab_templates SET
		hints = CASE WHEN $2::text IS NULL THEN hints ELSE $2 END,
		solution_md = COALESCE($3, solution_md)
		WHERE docker_context = $1 AND generated_by = 'review' AND deleted_at IS NULL`, dir, hl, solution)
	return err
}

// upsert creates or refreshes the template of a repo lab. A template an admin deleted is left exactly
// as it is (deleted=true): no metadata and no points change, and no new row is created for its slug.
// A template an admin disabled keeps is_active=false.
func (s *Service) upsert(ctx context.Context, m *meta) (deleted bool, err error) {
	var cur struct {
		ID      string     `db:"id"`
		Deleted *time.Time `db:"deleted_at"`
	}
	// Live rows first, so a deleted row never shadows a live one with the same image.
	err = s.db.GetContext(ctx, &cur, `SELECT id, deleted_at FROM lab_templates WHERE docker_image = $1
		ORDER BY deleted_at IS NOT NULL LIMIT 1`, m.slug)
	if err == nil && cur.Deleted != nil {
		return true, nil
	}
	id := cur.ID
	cve, hints := db.StringList(m.cveRefs), db.HintList(m.hints)
	if cve == nil {
		cve = db.StringList{}
	}
	if hints == nil {
		hints = db.HintList{}
	}
	switch {
	case errors.Is(err, sql.ErrNoRows):
		err = s.db.GetContext(ctx, &id, `INSERT INTO lab_templates
			(name, description, docker_image, docker_context, difficulty, max_time_minutes, cpu_limit, memory_limit, ports,
			 is_active, category, challenge_type, generated_by, os_type, cve_references, hints,
			 security_profile, extra_caps, no_new_privileges, tmpfs_paths, flag_mode, flag_base, solution_md)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING id`,
			m.name, m.description, m.slug, m.contextPath, m.difficulty, m.timeLimit, m.cpu, m.memory, m.ports,
			m.category, m.challengeType, m.generatedBy, m.osType, cve, hints,
			m.profile, db.StringList(m.caps), m.noNewPrivileges, db.StringList(m.tmpfs), m.flagMode, m.flagBase, m.solution)
	case err == nil:
		// The hardening columns are owned by the labels (labs.UpdateTemplate refuses to change them
		// for repo labs). `shared` is not touched: it is an admin decision.
		_, err = s.db.ExecContext(ctx, `UPDATE lab_templates SET name=$2, description=$3, difficulty=$4, max_time_minutes=$5,
			cpu_limit=$6, memory_limit=$7, docker_context=$8, ports=$9, is_active=NOT admin_disabled, category=$10, challenge_type=$11,
			generated_by=$12, os_type=$13, cve_references=$14, hints=$15,
			security_profile=$16, extra_caps=$17, no_new_privileges=$18, tmpfs_paths=$19,
			flag_mode=$20, flag_base=$21, solution_md=$22 WHERE id = $1`,
			id, m.name, m.description, m.difficulty, m.timeLimit, m.cpu, m.memory, m.contextPath, m.ports,
			m.category, m.challengeType, m.generatedBy, m.osType, cve, hints,
			m.profile, db.StringList(m.caps), m.noNewPrivileges, db.StringList(m.tmpfs), m.flagMode, m.flagBase, m.solution)
	}
	if err != nil {
		return false, err
	}
	var flagID string
	ferr := s.db.GetContext(ctx, &flagID, `SELECT id FROM flags WHERE template_id = $1 LIMIT 1`, id)
	if errors.Is(ferr, sql.ErrNoRows) {
		_, err = s.db.ExecContext(ctx, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1,$2,$3)`, id, m.flagHash, m.points)
		return false, err
	}
	if ferr != nil {
		return false, ferr
	}
	_, err = s.db.ExecContext(ctx, `UPDATE flags SET flag_hash=$2, points=$3 WHERE id = $1`, flagID, m.flagHash, m.points)
	return false, err
}
