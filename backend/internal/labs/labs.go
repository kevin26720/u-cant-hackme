// Package labs manages lab templates, unlocks (crates) and the lifecycle of
// per-user Docker lab instances.
package labs

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"path"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/cosmetics"
	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/storage"
	"ctf-platform/backend/internal/vpn"
)

// vpnGate is the part of vpn.Service the lab lifecycle needs; an interface so
// tests can stand in for the VPN cluster.
type vpnGate interface {
	ActiveSession(ctx context.Context, userID string) (*vpn.Session, bool)
	SyncACL(ctx context.Context, grants []vpn.Grant)
	Traffic(ctx context.Context) map[string]int64
	ConnectNetwork(ctx context.Context, networkID string)
	EnsureNetworks(ctx context.Context, networkIDs []string)
	DisconnectNetwork(ctx context.Context, networkID string)
}

// dockerAPI is the part of docker.Service the lab lifecycle needs; an interface so
// tests can stand in for the Docker daemon (see fakeDocker in labs_test.go).
type dockerAPI interface {
	EnsureImage(ctx context.Context, contextPath, repo string) (ref string, built bool, err error)
	ImageExists(ctx context.Context, ref string) bool
	PullImage(ctx context.Context, ref string) error
	CreateNetwork(ctx context.Context, name string) (string, error)
	CreateContainer(ctx context.Context, o docker.CreateContainerOptions) (*docker.CreatedContainer, error)
	RemoveContainer(ctx context.Context, id string)
	RemoveNetwork(ctx context.Context, id string)
	GetLogs(ctx context.Context, id string, tail int) []string
	ListByLabel(ctx context.Context, key, value string) ([]string, error)
	ContainerNetworks(ctx context.Context, id string) []string
	IsRunning(ctx context.Context, id string) bool
}

var _ dockerAPI = (*docker.Service)(nil)

type Service struct {
	db     *sqlx.DB
	docker dockerAPI // nil when no Docker daemon is wired (tests)
	vpn    vpnGate   // nil when no VPN cluster is wired (tests)
	minio  *storage.Minio
	// startMu serialises StartLab so two concurrent requests cannot both pass the "no running lab"
	// check, and two users cannot both create the same shared container. It assumes one backend replica.
	startMu sync.Mutex
	// aclMu keeps concurrent ACL syncs from interleaving their per-node rewrites.
	aclMu sync.Mutex

	// intn is the random source of the chest draws; nil means the OS CSPRNG (cosmetics.SecureIntn). Only
	// tests set it, to make a draw deterministic.
	intn cosmetics.Intn

	limits Limits
	usage  hostUsage
	cfg    *config.Config

	// mu guards the in-memory bookkeeping below.
	mu sync.Mutex
	// emptyShared: shared containers with no user on them, kept until their grace period ends
	// so the next user to arrive reuses them instead of paying a new start.
	emptyShared map[string]*emptyShared // by template id
	// vpnDownSince / lastBytes feed idle detection (see idle.go).
	vpnDownSince map[string]time.Time
	lastBytes    map[string]int64

	// files brings a lab's files from the object store into LABS_PATH before its image is built
	// (labstore.Store). nil = the files are already on disk (tests, integration tests).
	files labFiles

	// async runs ReleaseSolved's background work; nil = a goroutine. Tests make it synchronous.
	async func(func())

	// tree is the skill tree the unlock rule follows (Phase 8H): the embedded skilltree.json; tests
	// swap in a small one keyed by their own templates.
	tree *skillTree
}

// labFiles is the part of labstore.Store that StartLab and DeleteTemplate use.
type labFiles interface {
	Materialize(ctx context.Context, name string) error
	// Remove deletes a container lab's files (object store and cache).
	Remove(ctx context.Context, name string) error
	// RemovePrefix deletes every object under prefix (download challenges) and returns how many.
	RemovePrefix(ctx context.Context, prefix string) (int, error)
}

// SetLabFiles wires the lab file store (see labstore).
func (s *Service) SetLabFiles(f labFiles) { s.files = f }

func NewService(d *sqlx.DB, dk *docker.Service, v *vpn.Service, m *storage.Minio, cfg *config.Config) *Service {
	s := &Service{
		db: d, minio: m, cfg: cfg, tree: defaultSkillTree,
		emptyShared:  map[string]*emptyShared{},
		vpnDownSince: map[string]time.Time{},
		lastBytes:    map[string]int64{},
	}
	if cfg != nil {
		s.limits = Limits{
			Pct:        cfg.CapacityPct,
			ReserveRAM: int64(cfg.PlatformReserveRAMMB) * 1024 * 1024,
			ReserveCPU: cfg.PlatformReserveCPU,
			Overcommit: cfg.CPUOvercommit,
		}
		if dk != nil {
			dk.SetMaxBuilds(cfg.MaxConcurrentBuilds)
		}
	}
	// Assigned only when non-nil: a nil *docker.Service / *vpn.Service stored in the interface
	// would compare != nil and be called.
	if dk != nil {
		s.docker = dk
	}
	if v != nil {
		s.vpn = v
	}
	return s
}

// ChallengeIcons are the artwork keys an author can pick for a community challenge's node (the frontend's
// ICON_IMAGES, minus the branch-entry arrow). An empty icon means none was chosen.
var ChallengeIcons = []string{"shield", "eye", "heart", "lock", "flag", "skull", "key", "gem", "chain", "node", "bulb", "question"}

// ValidIcon reports whether icon is empty (none chosen) or one of ChallengeIcons.
func ValidIcon(icon string) bool {
	if icon == "" {
		return true
	}
	for _, k := range ChallengeIcons {
		if k == icon {
			return true
		}
	}
	return false
}

// TemplateInput is the full set of columns accepted when creating a template.
type TemplateInput struct {
	Name             string
	Description      *string
	DockerImage      string
	DockerContext    *string
	Difficulty       string
	MaxTimeMinutes   int
	CPULimit         float64
	MemoryLimit      string
	Ports            string
	Category         string
	DeliveryMode     string
	GeneratedBy      string
	ArtifactPrefix   *string
	ArtifactManifest any
	Shared           bool
	// FlagMode "dynamic" needs FlagBase (see flags.Generate); empty means "static".
	FlagMode string
	FlagBase *string
	// AuthorID: the user who uploaded it (review uploads); nil for platform challenges.
	AuthorID *string
	// Icon: the map artwork the author picked (one of ChallengeIcons); "" for none.
	Icon string
	// Hints and SolutionMD: the challenge's HINTS.json / SOLUTION.md (Phase 8G); nil without them.
	Hints      db.HintList
	SolutionMD *string
}

func (s *Service) CreateTemplate(ctx context.Context, in TemplateInput) (*models.LabTemplate, error) {
	if in.Difficulty == "" {
		in.Difficulty = "easy"
	}
	if in.MaxTimeMinutes == 0 {
		in.MaxTimeMinutes = 60
	}
	if in.CPULimit == 0 {
		in.CPULimit = 0.5
	}
	if in.MemoryLimit == "" {
		in.MemoryLimit = "256m"
	}
	if in.Ports == "" {
		in.Ports = "80"
	}
	if in.Category == "" {
		in.Category = "web"
	}
	if in.DeliveryMode == "" {
		in.DeliveryMode = "container"
	}
	if in.GeneratedBy == "" {
		in.GeneratedBy = "manual"
	}
	if in.FlagMode == "" {
		in.FlagMode = flags.ModeStatic
	}
	if in.FlagMode == flags.ModeDynamic && (in.FlagBase == nil || *in.FlagBase == "") {
		return nil, httpx.BadRequest("A dynamic-flag template needs a flag base")
	}
	var manifest db.JSONText
	if in.ArtifactManifest != nil {
		manifest = db.NewJSON(in.ArtifactManifest)
	}
	var t models.LabTemplate
	err := s.db.GetContext(ctx, &t, `INSERT INTO lab_templates
		(name, description, docker_image, docker_context, difficulty, max_time_minutes, cpu_limit, memory_limit, ports,
		 category, delivery_mode, generated_by, artifact_prefix, artifact_manifest, shared, flag_mode, flag_base, author_id,
		 hints, solution_md, icon)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
		in.Name, in.Description, in.DockerImage, in.DockerContext, in.Difficulty, in.MaxTimeMinutes, in.CPULimit,
		in.MemoryLimit, in.Ports, in.Category, in.DeliveryMode, in.GeneratedBy, in.ArtifactPrefix, manifest, in.Shared,
		in.FlagMode, in.FlagBase, in.AuthorID, in.Hints, in.SolutionMD, in.Icon)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// TemplatePatch carries the optional fields of PATCH /admin/templates/:id.
type TemplatePatch struct {
	Name           *string  `json:"name"`
	Description    *string  `json:"description"`
	DockerImage    *string  `json:"docker_image"`
	DockerContext  *string  `json:"docker_context"`
	Difficulty     *string  `json:"difficulty" enums:"easy,medium,hard,insane"`
	MaxTimeMinutes *int     `json:"max_time_minutes"`
	CPULimit       *float64 `json:"cpu_limit"`
	MemoryLimit    *string  `json:"memory_limit"`
	Category       *string  `json:"category"`
	DeliveryMode   *string  `json:"delivery_mode"`
	Ports          *string  `json:"ports"`
	IsActive       *bool    `json:"is_active"`
	Shared         *bool    `json:"shared"`
	// Hardening (see effectiveProfile). Only for templates the scanner does not manage
	// (uploaded/reviewed ones): repo labs take it from their ctf.* labels at every boot.
	SecurityProfile *string   `json:"security_profile" enums:"standard,strict"`
	ExtraCaps       *[]string `json:"extra_caps"`
	NoNewPrivileges *bool     `json:"no_new_privileges"`
	TmpfsPaths      *[]string `json:"tmpfs_paths"`
}

// scannerManaged reports whether the lab scanner owns t's metadata (a repo lab under
// LABS_PATH): its hardening comes from the Dockerfile labels and is rewritten at every boot,
// so changing it through the API would silently be lost. Same rule the scanner uses.
func scannerManaged(t *models.LabTemplate) bool {
	return t.DockerContext != nil && *t.DockerContext != "" && t.GeneratedBy != "review" &&
		!strings.HasPrefix(*t.DockerContext, "reviewed-")
}

// neverShared are the labs that must always run one container per player. xss-attack runs its own admin
// bot whose cookie is the flag: on a shared container one player's stored payload would be served to the
// others and the bot would act for everybody at once.
var neverShared = map[string]bool{"xss-attack": true}

func (s *Service) UpdateTemplate(ctx context.Context, id string, p TemplatePatch) (*models.LabTemplate, error) {
	t, err := s.liveTemplate(ctx, id)
	if err != nil {
		return nil, err
	}
	if p.Name != nil {
		t.Name = *p.Name
	}
	if p.Description != nil {
		t.Description = p.Description
	}
	if p.DockerImage != nil {
		t.DockerImage = *p.DockerImage
	}
	if p.DockerContext != nil {
		t.DockerContext = p.DockerContext
	}
	if p.Difficulty != nil {
		t.Difficulty = *p.Difficulty
	}
	if p.MaxTimeMinutes != nil {
		t.MaxTimeMinutes = *p.MaxTimeMinutes
	}
	if p.CPULimit != nil {
		t.CPULimit = *p.CPULimit
	}
	if p.MemoryLimit != nil {
		t.MemoryLimit = *p.MemoryLimit
	}
	if p.Category != nil {
		t.Category = *p.Category
	}
	if p.DeliveryMode != nil {
		t.DeliveryMode = *p.DeliveryMode
	}
	if p.Ports != nil {
		t.Ports = *p.Ports
	}
	if p.Shared != nil {
		t.Shared = *p.Shared
	}
	if t.Shared && neverShared[labKey(*t)] {
		return nil, httpx.BadRequest("Este reto no puede ser compartido: cada jugador necesita su propio contenedor.")
	}
	if p.IsActive != nil {
		// An admin decision: the lab scanner keeps a disabled repo lab off at the next boot.
		t.IsActive = *p.IsActive
		t.AdminDisabled = !*p.IsActive
	}
	if p.SecurityProfile != nil || p.ExtraCaps != nil || p.NoNewPrivileges != nil || p.TmpfsPaths != nil {
		if scannerManaged(t) {
			return nil, httpx.BadRequest("La seguridad de este reto se define con las etiquetas ctf.* de su Dockerfile (ctf.security_profile, ctf.caps, ctf.no_new_privileges, ctf.tmpfs)")
		}
		if p.SecurityProfile != nil {
			t.SecurityProfile = *p.SecurityProfile
		}
		if p.ExtraCaps != nil {
			t.ExtraCaps = docker.NormalizeCaps(*p.ExtraCaps)
		}
		if p.NoNewPrivileges != nil {
			t.NoNewPrivileges = *p.NoNewPrivileges
		}
		if p.TmpfsPaths != nil {
			t.TmpfsPaths = *p.TmpfsPaths
		}
		if err := validateProfile(t.SecurityProfile, t.ExtraCaps, t.TmpfsPaths); err != nil {
			return nil, httpx.BadRequest(err.Error())
		}
	}
	err = s.db.GetContext(ctx, t, `UPDATE lab_templates SET name=$2, description=$3, docker_image=$4, docker_context=$5,
		difficulty=$6, max_time_minutes=$7, cpu_limit=$8, memory_limit=$9, category=$10, delivery_mode=$11, ports=$12, is_active=$13, shared=$14,
		security_profile=$15, extra_caps=$16, no_new_privileges=$17, tmpfs_paths=$18, admin_disabled=$19
		WHERE id = $1 AND deleted_at IS NULL RETURNING *`, t.ID, t.Name, t.Description, t.DockerImage, t.DockerContext, t.Difficulty,
		t.MaxTimeMinutes, t.CPULimit, t.MemoryLimit, t.Category, t.DeliveryMode, t.Ports, t.IsActive, t.Shared,
		t.SecurityProfile, t.ExtraCaps, t.NoNewPrivileges, t.TmpfsPaths, t.AdminDisabled)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Template not found")
	}
	return t, err
}

// rawTemplate returns any template, deleted ones included (instance and bitácora lookups need them).
func (s *Service) rawTemplate(ctx context.Context, id string) (*models.LabTemplate, error) {
	var t models.LabTemplate
	err := s.db.GetContext(ctx, &t, `SELECT * FROM lab_templates WHERE id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Template not found")
	}
	return &t, err
}

// liveTemplate is rawTemplate without deleted templates: a deleted template does not exist for
// players nor for the admin API (404).
func (s *Service) liveTemplate(ctx context.Context, id string) (*models.LabTemplate, error) {
	t, err := s.rawTemplate(ctx, id)
	if err == nil && t.DeletedAt != nil {
		return nil, httpx.NotFound("Template not found")
	}
	return t, err
}

func (s *Service) attachFlags(ctx context.Context, tpls []models.LabTemplate) ([]models.LabTemplateView, error) {
	views := make([]models.LabTemplateView, len(tpls))
	if len(tpls) == 0 {
		return views, nil
	}
	ids := make([]string, len(tpls))
	for i, t := range tpls {
		ids[i] = t.ID
	}
	var fl []models.PublicFlag
	if err := s.db.SelectContext(ctx, &fl, `SELECT id, template_id, points FROM flags WHERE template_id::text = ANY($1)`, ids); err != nil {
		return nil, err
	}
	by := map[string][]models.PublicFlag{}
	for _, f := range fl {
		by[f.TemplateID] = append(by[f.TemplateID], f)
	}
	authors, err := s.authorNames(ctx, tpls)
	if err != nil {
		return nil, err
	}
	for i, t := range tpls {
		t.Key = labKey(t)
		t.ArtifactPrefix = nil // never expose the storage prefix
		fs := by[t.ID]
		if fs == nil {
			fs = []models.PublicFlag{}
		}
		views[i] = models.LabTemplateView{LabTemplate: t, Flags: fs}
		if t.AuthorID != nil {
			name := authors[*t.AuthorID]
			if name == "" {
				name = AnonymousAuthor // the author's account was deleted
			}
			views[i].Author = &name
		}
	}
	return views, nil
}

// AnonymousAuthor is shown for an author without a nickname. The email is never shown.
const AnonymousAuthor = "anónimo"

// authorNames maps author ids to their public name (users.nickname).
func (s *Service) authorNames(ctx context.Context, tpls []models.LabTemplate) (map[string]string, error) {
	var ids []string
	for _, t := range tpls {
		if t.AuthorID != nil {
			ids = append(ids, *t.AuthorID)
		}
	}
	out := map[string]string{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ID   string `db:"id"`
		Name string `db:"name"`
	}
	if err := s.db.SelectContext(ctx, &rows, `SELECT id::text AS id, COALESCE(NULLIF(trim(nickname), ''), $2) AS name
		FROM users WHERE id::text = ANY($1)`, ids, AnonymousAuthor); err != nil {
		return nil, err
	}
	for _, r := range rows {
		out[r.ID] = r.Name
	}
	return out, nil
}

// IsCommunity reports whether t is a challenge uploaded through the review (community or admin upload).
func IsCommunity(t models.LabTemplate) bool { return t.GeneratedBy == "review" }

func (s *Service) Templates(ctx context.Context) ([]models.LabTemplateView, error) {
	var tpls []models.LabTemplate
	if err := s.db.SelectContext(ctx, &tpls, `SELECT * FROM lab_templates WHERE is_active = true AND deleted_at IS NULL
		ORDER BY difficulty ASC`); err != nil {
		return nil, err
	}
	return s.attachFlags(ctx, tpls)
}

// CommunityLab is a community challenge as GET /labs/community lists it.
type CommunityLab struct {
	models.LabTemplateView
	// PublishedAt: when its review approved it (nil for uploads older than Phase 8D's bookkeeping).
	PublishedAt *time.Time `json:"published_at"`
}

// CommunityTemplates lists the challenges uploaded through the review that are active and not
// deleted, newest first, with their author's nickname.
func (s *Service) CommunityTemplates(ctx context.Context) ([]CommunityLab, error) {
	var tpls []models.LabTemplate
	if err := s.db.SelectContext(ctx, &tpls, `SELECT * FROM lab_templates WHERE generated_by = 'review' AND is_active = true
		AND deleted_at IS NULL ORDER BY name`); err != nil {
		return nil, err
	}
	views, err := s.attachFlags(ctx, tpls)
	if err != nil {
		return nil, err
	}
	var dates []struct {
		TemplateID string    `db:"template_id"`
		At         time.Time `db:"at"`
	}
	if err := s.db.SelectContext(ctx, &dates, `SELECT template_id, max(updated_at) AS at FROM template_reviews
		WHERE template_id IS NOT NULL AND status = 'completed' GROUP BY template_id`); err != nil {
		return nil, err
	}
	at := map[string]time.Time{}
	for _, d := range dates {
		at[d.TemplateID] = d.At
	}
	out := make([]CommunityLab, len(views))
	for i, v := range views {
		out[i] = CommunityLab{LabTemplateView: v}
		if t, ok := at[v.ID]; ok {
			out[i].PublishedAt = &t
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i].PublishedAt, out[j].PublishedAt
		if a == nil || b == nil {
			return a != nil
		}
		return a.After(*b)
	})
	return out, nil
}

// AdminTemplates lists every template that is not deleted, disabled ones included (admin panel).
func (s *Service) AdminTemplates(ctx context.Context) ([]models.LabTemplateView, error) {
	var tpls []models.LabTemplate
	if err := s.db.SelectContext(ctx, &tpls, `SELECT * FROM lab_templates WHERE deleted_at IS NULL
		ORDER BY is_active DESC, name ASC`); err != nil {
		return nil, err
	}
	return s.attachFlags(ctx, tpls)
}

func (s *Service) Template(ctx context.Context, id string) (*models.LabTemplateView, error) {
	t, err := s.liveTemplate(ctx, id)
	if err != nil {
		return nil, err
	}
	v, err := s.attachFlags(ctx, []models.LabTemplate{*t})
	if err != nil {
		return nil, err
	}
	return &v[0], nil
}

// TemplateUnlock is a template plus the caller's unlock state and progress (Phase 8H).
type TemplateUnlock struct {
	models.LabTemplateView
	Unlocked bool `json:"unlocked"`
	// UnlockSource says why it is open (see TemplatesWithUnlocks): admin, root (a branch root, or a tree
	// node whose prerequisites are all disabled or deleted), tree (a prerequisite solved), box (opened
	// with a crate), community, starter (an easy challenge that is not on the tree, or a manual grant),
	// solved (solved before and not open otherwise), or locked.
	UnlockSource string `json:"unlock_source" enums:"admin,root,tree,box,community,starter,solved,locked"`
	// Solved: the caller has a correct submission on it (same definition as GET …/hints `solved`).
	Solved bool `json:"solved"`
	// SolvedAt: when it was solved (first correct submission); null if not solved.
	SolvedAt *time.Time `json:"solved_at"`
	// PointsAwarded: what solving it gave (after the hint penalty); null if not solved.
	PointsAwarded *int `json:"points_awarded"`
}

// Unlock sources (TemplateUnlock.UnlockSource).
const (
	UnlockAdmin     = "admin"
	UnlockRoot      = "root"
	UnlockTree      = "tree"
	UnlockBox       = "box"
	UnlockCommunity = "community"
	UnlockStarter   = "starter"
	UnlockSolved    = "solved"
	UnlockLocked    = "locked"
)

// ErrLocked is the 403 a player gets on a challenge the unlock rule keeps closed.
const ErrLocked = "Reto bloqueado: resuelve uno de sus requisitos o abre un cofre."

// solvedTemplate is one template the user solved.
type solvedTemplate struct {
	TemplateID string    `db:"template_id"`
	At         time.Time `db:"at"`
	Points     int       `db:"points"`
}

// solvedBy returns the templates userID solved (any correct submission on any of its flags, the same
// definition HintState uses), by template id, and the lab keys of those templates, deleted and
// disabled ones included: solving a prerequisite counts even if an admin later switched it off.
func (s *Service) solvedBy(ctx context.Context, userID string) (map[string]solvedTemplate, map[string]bool, error) {
	var rows []solvedTemplate
	if err := s.db.SelectContext(ctx, &rows, `SELECT f.template_id::text AS template_id, MIN(uf.submitted_at) AS at,
		SUM(COALESCE(uf.points_awarded, f.points))::int AS points
		FROM user_flags uf JOIN flags f ON f.id = uf.flag_id WHERE uf.user_id::text = $1 GROUP BY f.template_id`, userID); err != nil {
		return nil, nil, err
	}
	byID := make(map[string]solvedTemplate, len(rows))
	ids := make([]string, 0, len(rows))
	for _, r := range rows {
		byID[r.TemplateID] = r
		ids = append(ids, r.TemplateID)
	}
	keys := map[string]bool{}
	if len(ids) == 0 {
		return byID, keys, nil
	}
	var tpls []models.LabTemplate
	if err := s.db.SelectContext(ctx, &tpls, `SELECT * FROM lab_templates WHERE id::text = ANY($1)`, ids); err != nil {
		return nil, nil, err
	}
	for _, t := range tpls {
		keys[labKey(t)] = true
	}
	return byID, keys, nil
}

// TemplatesWithUnlocks lists the active templates with the caller's unlock state. The rule (Phase 8H),
// first match wins:
//  1. admin: everything;
//  2. root: the root of a tree branch, or a tree node none of whose prerequisites is an active
//     template (an admin disabled or deleted them all: the branch must not be cut);
//  3. tree: the user solved any of its prerequisites;
//     (a "reto extra" skips 2 and 3: the tree never opens it, only a crate or a manual grant does, and
//     then whatever its prerequisites; so a crate's extra stays "box" after its old prerequisite is
//     solved and the player keeps owning it)
//  4. box: opened with a crate (user_lab_unlocks; a row with source 'starter' is a manual grant and
//     reads "starter");
//  5. community: an uploaded challenge, open to everyone (Phase 8D);
//  6. starter: an easy challenge that is not on the tree;
//  7. solved: solved before (e.g. while every easy challenge was a starter) and not open otherwise;
//  8. locked.
//
// Tree nodes are no longer open just for being easy: they follow the tree.
func (s *Service) TemplatesWithUnlocks(ctx context.Context, userID, role string) ([]TemplateUnlock, error) {
	tpls, err := s.Templates(ctx)
	if err != nil {
		return nil, err
	}
	solved, solvedKeys, err := s.solvedBy(ctx, userID)
	if err != nil {
		return nil, err
	}
	var grants []struct {
		TemplateID string `db:"template_id"`
		Source     string `db:"source"`
	}
	if err := s.db.SelectContext(ctx, &grants, `SELECT template_id::text AS template_id, source::text AS source
		FROM user_lab_unlocks WHERE user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	granted := map[string]string{}
	for _, g := range grants {
		granted[g.TemplateID] = UnlockBox
		if g.Source == "starter" {
			granted[g.TemplateID] = UnlockStarter
		}
	}
	// t.Key, not labKey(t.LabTemplate): attachFlags already blanked the views' storage prefix, without
	// which a download challenge's key would fall back to its docker_image.
	live := map[string]bool{}
	for _, t := range tpls {
		live[t.Key] = true
	}
	tree := s.tree
	if tree == nil {
		tree = defaultSkillTree
	}
	out := make([]TemplateUnlock, len(tpls))
	for i, t := range tpls {
		key := t.Key
		onTree := tree.has(key)
		src := UnlockLocked
		switch {
		case models.IsStaff(role):
			src = UnlockAdmin
		case onTree && !tree.isExtra(key) && noneLive(tree.requires[key], live):
			src = UnlockRoot
		case onTree && !tree.isExtra(key) && anyOf(tree.requires[key], solvedKeys):
			src = UnlockTree
		case granted[t.ID] != "":
			src = granted[t.ID]
		case IsCommunity(t.LabTemplate):
			src = UnlockCommunity
		case !onTree && t.Difficulty == "easy":
			src = UnlockStarter
		}
		u := TemplateUnlock{LabTemplateView: t, UnlockSource: src}
		if st, ok := solved[t.ID]; ok {
			at, pts := st.At, st.Points
			u.Solved, u.SolvedAt, u.PointsAwarded = true, &at, &pts
			if src == UnlockLocked {
				u.UnlockSource = UnlockSolved
			}
		}
		u.Unlocked = u.UnlockSource != UnlockLocked
		out[i] = u
	}
	return out, nil
}

// noneLive reports whether none of keys is an active template (true for a root: no prerequisites).
func noneLive(keys []string, live map[string]bool) bool {
	for _, k := range keys {
		if live[k] {
			return false
		}
	}
	return true
}

// anyOf reports whether any of keys is in set.
func anyOf(keys []string, set map[string]bool) bool {
	for _, k := range keys {
		if set[k] {
			return true
		}
	}
	return false
}

// Locked reports whether the unlock rule keeps templateID closed for this user. Only an active template
// can be locked: an unknown, disabled or deleted one is left to the caller's own checks (a disabled
// challenge still accepts the flag of whoever was solving it, Phase 8C).
func (s *Service) Locked(ctx context.Context, userID, role, templateID string) (bool, error) {
	if models.IsStaff(role) {
		return false, nil
	}
	list, err := s.TemplatesWithUnlocks(ctx, userID, role)
	if err != nil {
		return false, err
	}
	for _, t := range list {
		if t.ID == templateID {
			return !t.Unlocked, nil
		}
	}
	return false, nil
}

// checkUnlocked returns the 403 ErrLocked when the unlock rule keeps templateID closed for this user.
func (s *Service) checkUnlocked(ctx context.Context, userID, role, templateID string) error {
	locked, err := s.Locked(ctx, userID, role, templateID)
	if err != nil {
		return err
	}
	if locked {
		return httpx.Forbidden(ErrLocked)
	}
	return nil
}

// Points a chest costs when redeemed (Recompensas screen). The only use of points besides the ranking.
var chestCosts = map[string]int{flags.ChestCommon: 300, flags.ChestSpecial: 500}

// CrateStatus is what a player holds: the mystery chests not opened yet, by kind (only "common" and
// "special" exist; earned by solving challenges with their full points or redeemed with points), the
// points they can still redeem and what a chest costs.
type CrateStatus struct {
	Common     int            `json:"common"`
	Special    int            `json:"special"`
	Opened     int            `json:"opened"`
	LockedLabs int            `json:"lockedLabs"`
	Points     int            `json:"points"`
	Costs      map[string]int `json:"costs"`
}

// redeemablePoints is what the user earned minus what they spent on redeemed chests.
func redeemablePoints(ctx context.Context, q sqlx.QueryerContext, userID string) (int, error) {
	var earned, spent int
	if err := sqlx.GetContext(ctx, q, &earned, `SELECT COALESCE(SUM(COALESCE(uf.points_awarded, f.points)),0)::int
		FROM user_flags uf JOIN flags f ON f.id = uf.flag_id WHERE uf.user_id::text = $1`, userID); err != nil {
		return 0, err
	}
	// Rewards collected from event tasks add to the balance (Phase 10C); the ranking counts them too.
	var fromEvents int
	if err := sqlx.GetContext(ctx, q, &fromEvents, `SELECT COALESCE(SUM(points),0)::int FROM event_task_claims WHERE user_id::text = $1`, userID); err != nil {
		return 0, err
	}
	earned += fromEvents
	if err := sqlx.GetContext(ctx, q, &spent, `SELECT COALESCE(SUM(cost),0)::int FROM user_chests WHERE user_id::text = $1`, userID); err != nil {
		return 0, err
	}
	if earned < spent {
		return 0, nil
	}
	return earned - spent, nil
}

func (s *Service) CrateStatus(ctx context.Context, userID string) (*CrateStatus, error) {
	var rows []struct {
		Kind   string `db:"kind"`
		Opened bool   `db:"opened"`
	}
	if err := s.db.SelectContext(ctx, &rows, `SELECT kind::text AS kind, opened_at IS NOT NULL AS opened FROM user_chests WHERE user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	st := &CrateStatus{Costs: chestCosts}
	for _, r := range rows {
		switch {
		case r.Opened:
			st.Opened++
		case r.Kind == flags.ChestSpecial:
			st.Special++
		default:
			st.Common++
		}
	}
	var err error
	if st.Points, err = redeemablePoints(ctx, s.db, userID); err != nil {
		return nil, err
	}
	unl, err := s.TemplatesWithUnlocks(ctx, userID, "")
	if err != nil {
		return nil, err
	}
	for _, t := range unl {
		if !t.Unlocked {
			st.LockedLabs++
		}
	}
	return st, nil
}

// RedeemCrate buys one chest of the given kind with points. The user's row is locked for the check and
// the insert, so two concurrent redemptions cannot spend the same points twice.
func (s *Service) RedeemCrate(ctx context.Context, userID, kind string) (*CrateStatus, error) {
	cost, ok := chestCosts[kind]
	if !ok {
		return nil, httpx.BadRequest("Tipo de cofre no válido: usa common o special.")
	}
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var locked string
	if err := tx.GetContext(ctx, &locked, `SELECT id::text FROM users WHERE id::text = $1 FOR UPDATE`, userID); err != nil {
		return nil, err
	}
	have, err := redeemablePoints(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	if have < cost {
		return nil, httpx.BadRequest(fmt.Sprintf("Puntos insuficientes: el cofre %s cuesta %d y tienes %d.", kind, cost, have))
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO user_chests (user_id, template_id, kind, source, cost) VALUES ($1, NULL, $2, 'redeem', $3)`,
		userID, kind, cost); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.CrateStatus(ctx, userID)
}

type UnlockedLab struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Difficulty string `json:"difficulty"`
	Category   string `json:"category"`
}

// OpenCrateResponse is what opening a chest answers. Exactly one of Reward (a cosmetic) or Unlocked (a
// lab: an extra challenge) is set, unless the chest was kept because nothing was left to give.
type OpenCrateResponse struct {
	Message  string            `json:"message"`
	Reward   *cosmetics.Reward `json:"reward"`
	Unlocked *UnlockedLab      `json:"unlocked"`
	Status   *CrateStatus      `json:"status"`
}

// chestWeights: how likely each lab difficulty is to be the one a chest unlocks. A special chest leans
// to the hard labs.
var chestWeights = map[string]map[string]int{
	flags.ChestCommon:  {"easy": 60, "medium": 30, "hard": 9, "insane": 1},
	flags.ChestSpecial: {"easy": 5, "medium": 20, "hard": 40, "insane": 35},
}

func pickByWeight(kind string, locked []TemplateUnlock) *TemplateUnlock {
	total := 0
	weights := make([]int, len(locked))
	for i, t := range locked {
		w, ok := chestWeights[kind][t.Difficulty]
		if !ok {
			w = 10
		}
		weights[i] = w
		total += w
	}
	if total <= 0 {
		return nil
	}
	roll := float64(cosmetics.SecureIntn(1_000_000)) / 1_000_000 * float64(total)
	for i := range locked {
		roll -= float64(weights[i])
		if roll <= 0 {
			return &locked[i]
		}
	}
	return &locked[len(locked)-1]
}

func (s *Service) roll() cosmetics.Intn {
	if s.intn != nil {
		return s.intn
	}
	return cosmetics.SecureIntn
}

// chestLabel is the kind of chest as the player reads it.
func chestLabel(kind string) string {
	if kind == flags.ChestSpecial {
		return "especial"
	}
	return "común"
}

// OpenCrate opens one of the caller's unopened chests of the given kind ("common" by default). The SERVER
// draws the reward: first the category with the odds of cosmetics.ChestOdds (CSPRNG), then an item of
// it the player does not own yet (weighted by rarity). An extra-challenge draw unlocks a locked "reto
// extra"; the other four give a cosmetic. A category with nothing left for this player is skipped and its
// share goes to the others; only when no category has anything is another locked lab unlocked (the old
// behaviour), and with nothing at all the chest is kept. The chest, the reward and its record are one
// transaction, and the user's row is locked so concurrent openings cannot give the same item twice.
func (s *Service) OpenCrate(ctx context.Context, userID, kind string) (*OpenCrateResponse, error) {
	if kind == "" {
		kind = flags.ChestCommon
	}
	if kind != flags.ChestCommon && kind != flags.ChestSpecial {
		return nil, httpx.BadRequest("Tipo de cofre no válido: usa common o special.")
	}
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var lock string
	if err := tx.GetContext(ctx, &lock, `SELECT id::text FROM users WHERE id::text = $1 FOR UPDATE`, userID); err != nil {
		return nil, err
	}
	// The locked labs are read AFTER the user's row is locked: two concurrent openings of one player cannot
	// both see the same lab as locked (and the second one would hit UNIQUE (user_id, template_id)).
	all, err := s.TemplatesWithUnlocks(ctx, userID, "")
	if err != nil {
		return nil, err
	}
	tree := s.tree
	if tree == nil {
		tree = defaultSkillTree
	}
	var locked, lockedExtras []TemplateUnlock
	for _, t := range all {
		if t.Unlocked {
			continue
		}
		locked = append(locked, t)
		if tree.isExtra(t.Key) {
			lockedExtras = append(lockedExtras, t)
		}
	}

	avail, err := cosmetics.AvailableCategories(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	avail[cosmetics.ExtraChallenge] = len(lockedExtras) > 0
	intn := s.roll()
	category := cosmetics.RollCategory(kind, avail, intn)
	pool := lockedExtras
	if category == "" {
		// Nothing wearable and no extra left: fall back to any other locked lab, as chests always did.
		if len(locked) == 0 {
			status, err := s.CrateStatus(ctx, userID)
			if err != nil {
				return nil, err
			}
			return &OpenCrateResponse{Message: "Ya tienes todos los cosméticos y laboratorios disponibles. Conservamos tu cofre.", Status: status}, nil
		}
		category = "lab"
		pool = locked
	}

	// The chest is spent, the reward given and recorded together, or none of it.
	var chestID string
	if err := tx.GetContext(ctx, &chestID, `UPDATE user_chests SET opened_at = now() WHERE id = (
		SELECT id FROM user_chests WHERE user_id::text = $1 AND kind = $2::chest_kind_enum AND opened_at IS NULL
		ORDER BY earned_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id::text`, userID, kind); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, httpx.BadRequest(fmt.Sprintf("No tienes un cofre %s sin abrir.", kind))
		}
		return nil, err
	}

	res := &OpenCrateResponse{}
	rewardID := ""
	if category == cosmetics.ExtraChallenge || category == "lab" {
		sel := pickByWeight(kind, pool)
		if sel == nil {
			return nil, httpx.BadRequest("No fue posible seleccionar un laboratorio para desbloquear.")
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO user_lab_unlocks (user_id, template_id, source, box_type) VALUES ($1,$2,'box',$3)`,
			userID, sel.ID, kind); err != nil {
			return nil, err
		}
		res.Unlocked = &UnlockedLab{ID: sel.ID, Name: sel.Name, Difficulty: sel.Difficulty, Category: sel.Category}
		res.Message = fmt.Sprintf("Cofre %s abierto: reto extra «%s» desbloqueado.", chestLabel(kind), sel.Name)
		rewardID = sel.ID
	} else {
		reward, err := cosmetics.DrawItem(ctx, tx, userID, category, intn)
		if err != nil {
			return nil, err
		}
		if reward == nil {
			return nil, fmt.Errorf("the %s category had no item to give", category)
		}
		res.Reward = reward
		res.Message = fmt.Sprintf("Cofre %s abierto: obtuviste «%s».", chestLabel(kind), reward.Name)
		rewardID = reward.ID
	}
	if _, err := tx.ExecContext(ctx, `UPDATE user_chests SET reward_category = $2, reward_id = $3 WHERE id::text = $1`, chestID, category, rewardID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if res.Status, err = s.CrateStatus(ctx, userID); err != nil {
		return nil, err
	}
	return res, nil
}

type Artifact struct {
	models.ArtifactItem
	Data []byte
}

// Artifact returns file index of a download challenge, only to a user the unlock rule lets play it
// (Phase 8H: 403 otherwise).
func (s *Service) Artifact(ctx context.Context, userID, role, templateID string, index int) (*Artifact, error) {
	var t models.LabTemplate
	err := s.db.GetContext(ctx, &t, `SELECT * FROM lab_templates WHERE id::text = $1 AND is_active = true AND deleted_at IS NULL`, templateID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if err != nil || t.DeliveryMode != "download" || t.ArtifactPrefix == nil || *t.ArtifactPrefix == "" {
		return nil, httpx.NotFound("Archivos del reto no encontrados")
	}
	if err := s.checkUnlocked(ctx, userID, role, templateID); err != nil {
		return nil, err
	}
	var manifest []models.ArtifactItem
	if len(t.ArtifactManifest.Raw) > 0 {
		_ = jsonUnmarshal(t.ArtifactManifest.Raw, &manifest)
	}
	if index < 0 || index >= len(manifest) {
		return nil, httpx.NotFound("Archivo del reto no encontrado")
	}
	item := manifest[index]
	data, err := s.minio.GetObject(ctx, *t.ArtifactPrefix, item.Name)
	if err != nil {
		return nil, err
	}
	return &Artifact{ArtifactItem: item, Data: data}, nil
}

// ----- instances -----

type InstanceWithTemplate struct {
	models.LabInstance
	Template *models.LabTemplate `json:"template"`
}

type InstanceWithRelations struct {
	models.LabInstance
	Template *models.LabTemplate `json:"template"`
	User     *models.UserSummary `json:"user"`
}

func (s *Service) runningInstance(ctx context.Context, userID string) (*models.LabInstance, error) {
	var i models.LabInstance
	err := s.db.GetContext(ctx, &i, `SELECT * FROM lab_instances WHERE user_id::text = $1 AND status = 'running' LIMIT 1`, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &i, err
}

func friendlyBuildError(name, dockerContext string, err error) string {
	raw := err.Error()
	parse := regexp.MustCompile(`(?i)dockerfile parse error line\s+(\d+)`).FindStringSubmatch(raw)
	instr := regexp.MustCompile(`(?i)unknown instruction:\s*([^\s]+)`).FindStringSubmatch(raw)
	if parse != nil {
		if instr != nil {
			return fmt.Sprintf(`No se pudo iniciar el laboratorio "%s" porque su Dockerfile en /labs/%s tiene un error de sintaxis en la linea %s (instruccion no valida: %s).`, name, dockerContext, parse[1], instr[1])
		}
		return fmt.Sprintf(`No se pudo iniciar el laboratorio "%s" porque su Dockerfile en /labs/%s tiene un error de sintaxis en la linea %s.`, name, dockerContext, parse[1])
	}
	return fmt.Sprintf(`No se pudo iniciar el laboratorio "%s" porque fallo la construccion de su imagen Docker en /labs/%s. Revisa el Dockerfile y los archivos del contexto.`, name, dockerContext)
}

// ErrVPNRequired is returned (412) when a container lab is started without
// an active VPN tunnel.
const ErrVPNRequired = "Conecta tu VPN antes de iniciar el reto: el laboratorio solo es accesible a través de tu túnel VPN."

// SyncACL pushes the current running labs to the VPN nodes so each owner can
// reach their lab target, and nobody else's, through their own tunnel.
func (s *Service) SyncACL(ctx context.Context) {
	if s.vpn == nil {
		return
	}
	s.aclMu.Lock()
	defer s.aclMu.Unlock()
	var networks []string
	if err := s.db.SelectContext(ctx, &networks, `SELECT DISTINCT network_id FROM lab_instances
		WHERE status = 'running' AND COALESCE(network_id, '') <> ''`); err != nil {
		slog.Warn("could not load running lab networks", "err", err)
	}
	s.vpn.EnsureNetworks(ctx, networks)
	var grants []vpn.Grant
	if err := s.db.SelectContext(ctx, &grants, `SELECT user_id::text AS user_id, COALESCE(vpn_ip, '') AS target_ip
		FROM lab_instances WHERE status = 'running'`); err != nil {
		slog.Warn("could not load running labs for VPN ACL", "err", err)
		return
	}
	s.vpn.SyncACL(ctx, grants)
}

// RunACLSync re-syncs the VPN ACL every 5 seconds, picking up reconnects,
// tunnel-IP changes and disconnects (which drop the user's access).
func (s *Service) RunACLSync(ctx context.Context) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.SyncACL(ctx)
		}
	}
}

func (s *Service) Active(ctx context.Context, userID string) (*InstanceWithTemplate, error) {
	inst, err := s.runningInstance(ctx, userID)
	if err != nil || inst == nil {
		return nil, err
	}
	t, err := s.rawTemplate(ctx, inst.TemplateID)
	if err != nil {
		return nil, err
	}
	return &InstanceWithTemplate{LabInstance: *inst, Template: t}, nil
}

func (s *Service) AllActive(ctx context.Context) ([]InstanceWithRelations, error) {
	var insts []models.LabInstance
	if err := s.db.SelectContext(ctx, &insts, `SELECT * FROM lab_instances WHERE status = 'running'`); err != nil {
		return nil, err
	}
	out := make([]InstanceWithRelations, 0, len(insts))
	for _, i := range insts {
		item := InstanceWithRelations{LabInstance: i}
		var t models.LabTemplate
		if err := s.db.GetContext(ctx, &t, `SELECT * FROM lab_templates WHERE id = $1`, i.TemplateID); err == nil {
			item.Template = &t
		}
		var u models.UserSummary
		if err := s.db.GetContext(ctx, &u, `SELECT id, email, role, is_active, created_at FROM users WHERE id = $1`, i.UserID); err == nil {
			item.User = &u
		}
		out = append(out, item)
	}
	return out, nil
}

type LogsResponse struct {
	Lines       []string `json:"lines"`
	InstanceID  string   `json:"instanceId"`
	ContainerID string   `json:"containerId"`
}

func (s *Service) Logs(ctx context.Context, userID, instanceID string, tail int) (*LogsResponse, error) {
	var inst models.LabInstance
	err := s.db.GetContext(ctx, &inst, `SELECT * FROM lab_instances WHERE id::text = $1 AND user_id::text = $2`, instanceID, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Instance not found or does not belong to this user")
	}
	if err != nil {
		return nil, err
	}
	if inst.Status != models.LabRunning && inst.Status != models.LabStopped {
		return nil, httpx.BadRequest("Instance is not in a readable state")
	}
	var shared bool
	if err := s.db.GetContext(ctx, &shared, `SELECT shared FROM lab_templates WHERE id = $1`, inst.TemplateID); err == nil && shared {
		// One container serves several users: its logs would show what the others are doing.
		return nil, httpx.Forbidden("Los registros no están disponibles en retos compartidos")
	}
	cid := deref(inst.ContainerID)
	return &LogsResponse{Lines: s.docker.GetLogs(ctx, cid, tail), InstanceID: inst.ID, ContainerID: cid}, nil
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func (s *Service) Stop(ctx context.Context, userID, instanceID string) error {
	var inst models.LabInstance
	err := s.db.GetContext(ctx, &inst, `SELECT * FROM lab_instances WHERE id::text = $1 AND user_id::text = $2 AND status = 'running'`, instanceID, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.NotFound("No active instance found")
	}
	if err != nil {
		return err
	}
	return s.Destroy(ctx, &inst, models.LabStopped)
}

func (s *Service) ForceDestroy(ctx context.Context, instanceID string) error {
	var inst models.LabInstance
	err := s.db.GetContext(ctx, &inst, `SELECT * FROM lab_instances WHERE id::text = $1 AND status = 'running'`, instanceID)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.NotFound("Instance not found")
	}
	if err != nil {
		return err
	}
	return s.Destroy(ctx, &inst, models.LabStopped)
}

// ExpiryFor returns when an instance started at `start` must be destroyed.
func ExpiryFor(start time.Time, maxMinutes int) time.Time {
	return start.Add(time.Duration(maxMinutes) * time.Minute)
}

// ExpireOnce destroys every running instance whose expires_at has passed and
// returns how many were expired. A lease still in use is extended first (see extendActive),
// so only the ones without recent activity, or already at their cap, are destroyed.
func (s *Service) ExpireOnce(ctx context.Context) (int, error) {
	if err := s.extendActive(ctx); err != nil {
		return 0, err
	}
	var expired []models.LabInstance
	if err := s.db.SelectContext(ctx, &expired, `SELECT * FROM lab_instances WHERE status = 'running' AND expires_at < now()`); err != nil {
		return 0, err
	}
	n := 0
	for i := range expired {
		slog.Info("auto-expiring instance", "id", expired[i].ID)
		if err := s.Destroy(ctx, &expired[i], models.LabExpired); err != nil {
			slog.Warn("expire failed", "id", expired[i].ID, "err", err)
			continue
		}
		n++
	}
	return n, nil
}

// extendActive gives more time to every running lease that reached expires_at while its user was still
// working on it: activity (frontend heartbeat, VPN traffic, flag attempt; see idle.go) within the last
// LabExtendActiveMinutes. It gets LabExtendMinutes more, clamped to its cap: creation (started_at) +
// min(LabMaxExtendFactor × the template's time limit, LabMaxTotalMinutes). A lease already at its cap,
// or without recent activity, is left alone and ExpireOnce destroys it as before. Each lease is a user's
// own, so on a shared container every user is extended (or not) on their own activity.
//
// It is one UPDATE: started_at is a timestamp without time zone, so the cap is computed in the database,
// with the same session time zone the row was written with, instead of in Go.
// With no config, or LabExtendMinutes <= 0, the extension is off.
func (s *Service) extendActive(ctx context.Context) error {
	if s.cfg == nil || s.cfg.LabExtendMinutes <= 0 {
		return nil
	}
	var ids []string
	err := s.db.SelectContext(ctx, &ids, `
		WITH due AS (
			SELECT i.id, i.expires_at,
				i.started_at::timestamptz + LEAST(make_interval(secs => $3::float8 * t.max_time_minutes * 60),
				                                  make_interval(mins => $4::int)) AS cap
			FROM lab_instances i JOIN lab_templates t ON t.id = i.template_id
			WHERE i.status = 'running' AND i.expires_at < now()
			  AND i.last_activity_at >= now() - make_interval(mins => $2::int)
		)
		UPDATE lab_instances i
		SET expires_at = LEAST(GREATEST(due.expires_at, now()) + make_interval(mins => $1::int), due.cap)
		FROM due
		WHERE i.id = due.id AND due.cap > now()
		RETURNING i.id::text`,
		s.cfg.LabExtendMinutes, s.cfg.LabExtendActiveMinutes, s.cfg.LabMaxExtendFactor, s.cfg.LabMaxTotalMinutes)
	if err != nil {
		return err
	}
	for _, id := range ids {
		slog.Info("extending active instance", "id", id, "minutes", s.cfg.LabExtendMinutes)
	}
	return nil
}

// RunExpirer, every 30 seconds: expires leases past their limit, releases idle users and
// removes shared labs that stayed empty.
func (s *Service) RunExpirer(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if _, err := s.ExpireOnce(ctx); err != nil {
				slog.Warn("expirer failed", "err", err)
			}
			s.ReleaseIdle(ctx)
			s.ReapEmptyShared(ctx)
		}
	}
}

// labKey is the stable public name of a template: the docker image of a container lab, or the last
// folder of the storage prefix of a downloadable one ("challenges/tree-padding-oracle" -> "tree-padding-oracle").
// The prefix itself is never exposed.
func labKey(t models.LabTemplate) string {
	if t.DeliveryMode == "download" && t.ArtifactPrefix != nil && *t.ArtifactPrefix != "" {
		return path.Base(*t.ArtifactPrefix)
	}
	return t.DockerImage
}
