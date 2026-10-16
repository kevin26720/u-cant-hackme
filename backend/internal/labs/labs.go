// Package labs manages lab templates, unlocks (crates) and the lifecycle of
// per-user Docker lab instances.
package labs

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"math/rand"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/storage"
	"ctf-platform/backend/internal/vpn"
)

const (
	attackerImage   = "ctf-lab-attacker:latest"
	attackerContext = "/labs/attacker"
)

var crateCosts = map[string]int{"bronze": 1, "silver": 2, "elite": 3}

// vpnGate is the part of vpn.Service the lab lifecycle needs; an interface so
// tests can stand in for the VPN cluster.
type vpnGate interface {
	ActiveSession(ctx context.Context, userID string) (*vpn.Session, bool)
	SyncACL(ctx context.Context, grants []vpn.Grant)
	ConnectNetwork(ctx context.Context, networkID string)
	DisconnectNetwork(ctx context.Context, networkID string)
}

type Service struct {
	db     *sqlx.DB
	docker *docker.Service
	vpn    vpnGate // nil when no VPN cluster is wired (tests)
	minio  *storage.Minio
	// startMu serialises StartLab per user so two concurrent requests cannot both pass the "no running lab" check.
	startMu sync.Mutex
	// aclMu keeps concurrent ACL syncs from interleaving their per-node rewrites.
	aclMu sync.Mutex
	// attackerBuilding is set while the attacker image is being built.
	attackerBuilding atomic.Bool
}

func NewService(d *sqlx.DB, dk *docker.Service, v *vpn.Service, m *storage.Minio) *Service {
	s := &Service{db: d, docker: dk, minio: m}
	if v != nil {
		s.vpn = v
	}
	return s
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
	var manifest db.JSONText
	if in.ArtifactManifest != nil {
		manifest = db.NewJSON(in.ArtifactManifest)
	}
	var t models.LabTemplate
	err := s.db.GetContext(ctx, &t, `INSERT INTO lab_templates
		(name, description, docker_image, docker_context, difficulty, max_time_minutes, cpu_limit, memory_limit, ports,
		 category, delivery_mode, generated_by, artifact_prefix, artifact_manifest)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
		in.Name, in.Description, in.DockerImage, in.DockerContext, in.Difficulty, in.MaxTimeMinutes, in.CPULimit,
		in.MemoryLimit, in.Ports, in.Category, in.DeliveryMode, in.GeneratedBy, in.ArtifactPrefix, manifest)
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
}

func (s *Service) UpdateTemplate(ctx context.Context, id string, p TemplatePatch) (*models.LabTemplate, error) {
	t, err := s.rawTemplate(ctx, id)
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
	if p.IsActive != nil {
		t.IsActive = *p.IsActive
	}
	err = s.db.GetContext(ctx, t, `UPDATE lab_templates SET name=$2, description=$3, docker_image=$4, docker_context=$5,
		difficulty=$6, max_time_minutes=$7, cpu_limit=$8, memory_limit=$9, category=$10, delivery_mode=$11, ports=$12, is_active=$13
		WHERE id = $1 RETURNING *`, t.ID, t.Name, t.Description, t.DockerImage, t.DockerContext, t.Difficulty,
		t.MaxTimeMinutes, t.CPULimit, t.MemoryLimit, t.Category, t.DeliveryMode, t.Ports, t.IsActive)
	return t, err
}

func (s *Service) rawTemplate(ctx context.Context, id string) (*models.LabTemplate, error) {
	var t models.LabTemplate
	err := s.db.GetContext(ctx, &t, `SELECT * FROM lab_templates WHERE id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Template not found")
	}
	return &t, err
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
	for i, t := range tpls {
		t.ArtifactPrefix = nil // never expose the storage prefix
		fs := by[t.ID]
		if fs == nil {
			fs = []models.PublicFlag{}
		}
		views[i] = models.LabTemplateView{LabTemplate: t, Flags: fs}
	}
	return views, nil
}

func (s *Service) Templates(ctx context.Context) ([]models.LabTemplateView, error) {
	var tpls []models.LabTemplate
	if err := s.db.SelectContext(ctx, &tpls, `SELECT * FROM lab_templates WHERE is_active = true ORDER BY difficulty ASC`); err != nil {
		return nil, err
	}
	return s.attachFlags(ctx, tpls)
}

func (s *Service) Template(ctx context.Context, id string) (*models.LabTemplateView, error) {
	t, err := s.rawTemplate(ctx, id)
	if err != nil {
		return nil, err
	}
	v, err := s.attachFlags(ctx, []models.LabTemplate{*t})
	if err != nil {
		return nil, err
	}
	return &v[0], nil
}

// TemplateUnlock is a template plus the caller's unlock state.
type TemplateUnlock struct {
	models.LabTemplateView
	Unlocked     bool   `json:"unlocked"`
	UnlockSource string `json:"unlock_source" enums:"admin,starter,box,locked"`
}

func starterIDs(tpls []models.LabTemplateView) map[string]bool {
	ids := map[string]bool{}
	for _, t := range tpls {
		if t.Difficulty == "easy" {
			ids[t.ID] = true
		}
	}
	if len(ids) > 0 {
		return ids
	}
	for i, t := range tpls {
		if i >= 2 {
			break
		}
		ids[t.ID] = true
	}
	return ids
}

func (s *Service) TemplatesWithUnlocks(ctx context.Context, userID, role string) ([]TemplateUnlock, error) {
	tpls, err := s.Templates(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]TemplateUnlock, len(tpls))
	if role == models.RoleAdmin {
		for i, t := range tpls {
			out[i] = TemplateUnlock{LabTemplateView: t, Unlocked: true, UnlockSource: "admin"}
		}
		return out, nil
	}
	starters := starterIDs(tpls)
	var unlocked []string
	if err := s.db.SelectContext(ctx, &unlocked, `SELECT template_id::text FROM user_lab_unlocks WHERE user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	box := map[string]bool{}
	for _, id := range unlocked {
		box[id] = true
	}
	for i, t := range tpls {
		src := "locked"
		if starters[t.ID] {
			src = "starter"
		} else if box[t.ID] {
			src = "box"
		}
		out[i] = TemplateUnlock{LabTemplateView: t, Unlocked: src != "locked", UnlockSource: src}
	}
	return out, nil
}

type CrateStatus struct {
	TotalPoints    int            `json:"totalPoints"`
	SolvedCount    int            `json:"solvedCount"`
	EarnedBoxes    int            `json:"earnedBoxes"`
	BonusCredits   int            `json:"bonusCredits"`
	OpenedBoxes    int            `json:"openedBoxes"`
	SpentBoxes     int            `json:"spentBoxes"`
	AvailableBoxes int            `json:"availableBoxes"`
	LockedLabs     int            `json:"lockedLabs"`
	CrateCosts     map[string]int `json:"crateCosts"`
}

func earnedBoxes(points int) int {
	switch {
	case points < 200:
		return 1
	case points < 500:
		return 2
	case points < 900:
		return 3
	case points < 1400:
		return 4
	}
	return 5 + (points-1400)/600
}

func (s *Service) CrateStatus(ctx context.Context, userID string) (*CrateStatus, error) {
	var prog struct {
		Total  int `db:"total"`
		Solved int `db:"solved"`
	}
	if err := s.db.GetContext(ctx, &prog, `SELECT COALESCE(SUM(f.points),0)::int AS total, COUNT(uf.id)::int AS solved
		FROM user_flags uf JOIN flags f ON f.id = uf.flag_id WHERE uf.user_id::text = $1`, userID); err != nil {
		return nil, err
	}
	var credits int
	if err := s.db.GetContext(ctx, &credits, `SELECT box_credits FROM users WHERE id::text = $1`, userID); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if credits < 0 {
		credits = 0
	}
	var boxTypes []sql.NullString
	if err := s.db.SelectContext(ctx, &boxTypes, `SELECT box_type FROM user_lab_unlocks WHERE user_id::text = $1 AND source = 'box'`, userID); err != nil {
		return nil, err
	}
	spent := 0
	for _, bt := range boxTypes {
		t := "bronze"
		if bt.Valid && bt.String != "" {
			t = bt.String
		}
		c, ok := crateCosts[t]
		if !ok {
			c = crateCosts["bronze"]
		}
		spent += c
	}
	earned := earnedBoxes(prog.Total)
	avail := earned + credits - spent
	if avail < 0 {
		avail = 0
	}
	unl, err := s.TemplatesWithUnlocks(ctx, userID, "")
	if err != nil {
		return nil, err
	}
	locked := 0
	for _, t := range unl {
		if !t.Unlocked {
			locked++
		}
	}
	return &CrateStatus{TotalPoints: prog.Total, SolvedCount: prog.Solved, EarnedBoxes: earned, BonusCredits: credits,
		OpenedBoxes: len(boxTypes), SpentBoxes: spent, AvailableBoxes: avail, LockedLabs: locked, CrateCosts: crateCosts}, nil
}

type UnlockedLab struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Difficulty string `json:"difficulty"`
	Category   string `json:"category"`
}

type OpenCrateResponse struct {
	Message  string       `json:"message"`
	Unlocked *UnlockedLab `json:"unlocked"`
	Status   *CrateStatus `json:"status"`
}

var difficultyWeights = map[string]map[string]int{
	"bronze": {"easy": 60, "medium": 30, "hard": 9, "insane": 1},
	"silver": {"easy": 20, "medium": 50, "hard": 25, "insane": 5},
	"elite":  {"easy": 5, "medium": 20, "hard": 40, "insane": 35},
}

func pickByWeight(typ string, locked []TemplateUnlock) *TemplateUnlock {
	total := 0
	weights := make([]int, len(locked))
	for i, t := range locked {
		w, ok := difficultyWeights[typ][t.Difficulty]
		if !ok {
			w = 10
		}
		weights[i] = w
		total += w
	}
	if total <= 0 {
		return nil
	}
	roll := rand.Float64() * float64(total)
	for i := range locked {
		roll -= float64(weights[i])
		if roll <= 0 {
			return &locked[i]
		}
	}
	return &locked[len(locked)-1]
}

func (s *Service) OpenCrate(ctx context.Context, userID, typ string) (*OpenCrateResponse, error) {
	if typ == "" {
		typ = "bronze"
	}
	status, err := s.CrateStatus(ctx, userID)
	if err != nil {
		return nil, err
	}
	cost := crateCosts[typ]
	if status.AvailableBoxes < cost {
		return nil, httpx.BadRequest(fmt.Sprintf("No tienes saldo suficiente para caja %s. Requiere %d cajas base.", strings.ToUpper(typ), cost))
	}
	all, err := s.TemplatesWithUnlocks(ctx, userID, "")
	if err != nil {
		return nil, err
	}
	var locked []TemplateUnlock
	for _, t := range all {
		if !t.Unlocked {
			locked = append(locked, t)
		}
	}
	if len(locked) == 0 {
		return &OpenCrateResponse{Message: "Ya tienes todos los laboratorios desbloqueados.", Status: status}, nil
	}
	sel := pickByWeight(typ, locked)
	if sel == nil {
		return nil, httpx.BadRequest("No fue posible seleccionar un laboratorio para desbloquear.")
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO user_lab_unlocks (user_id, template_id, source, box_type) VALUES ($1,$2,'box',$3)`,
		userID, sel.ID, typ); err != nil {
		return nil, err
	}
	// The crate cost is already accounted for through spentBoxes (derived from
	// user_lab_unlocks); also deducting box_credits would charge every crate twice,
	// which the original NestJS implementation did.
	next, err := s.CrateStatus(ctx, userID)
	if err != nil {
		return nil, err
	}
	return &OpenCrateResponse{
		Message:  fmt.Sprintf("Caja %s abierta (%d): %s desbloqueado.", strings.ToUpper(typ), cost, sel.Name),
		Unlocked: &UnlockedLab{ID: sel.ID, Name: sel.Name, Difficulty: sel.Difficulty, Category: sel.Category},
		Status:   next,
	}, nil
}

type Artifact struct {
	models.ArtifactItem
	Data []byte
}

func (s *Service) Artifact(ctx context.Context, templateID string, index int) (*Artifact, error) {
	var t models.LabTemplate
	err := s.db.GetContext(ctx, &t, `SELECT * FROM lab_templates WHERE id::text = $1 AND is_active = true`, templateID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if err != nil || t.DeliveryMode != "download" || t.ArtifactPrefix == nil || *t.ArtifactPrefix == "" {
		return nil, httpx.NotFound("Archivos del reto no encontrados")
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

func (s *Service) StartLab(ctx context.Context, userID, templateID, role string) (*models.LabInstance, error) {
	s.startMu.Lock()
	defer s.startMu.Unlock()

	if active, err := s.runningInstance(ctx, userID); err != nil {
		return nil, err
	} else if active != nil {
		return nil, httpx.BadRequest("You already have a running lab. Stop it before starting a new one.")
	}
	tv, err := s.Template(ctx, templateID)
	if err != nil {
		return nil, err
	}
	tpl := tv.LabTemplate
	if tpl.DeliveryMode == "download" {
		return nil, httpx.BadRequest("Este reto se entrega mediante archivos; descárgalos desde su página")
	}
	if role != models.RoleAdmin {
		list, err := s.TemplatesWithUnlocks(ctx, userID, role)
		if err != nil {
			return nil, err
		}
		unlocked := false
		for _, t := range list {
			if t.ID == templateID {
				unlocked = t.Unlocked
			}
		}
		if !unlocked {
			return nil, httpx.Forbidden("Laboratorio bloqueado. Abre cajas para desbloquear operaciones.")
		}
	}
	// Container labs are only reachable through the user's own VPN tunnel,
	// so there's no point building one for a user who isn't connected.
	if s.vpn == nil {
		return nil, httpx.PreconditionFailed(ErrVPNRequired)
	}
	if _, ok := s.vpn.ActiveSession(ctx, userID); !ok {
		return nil, httpx.PreconditionFailed(ErrVPNRequired)
	}

	now := time.Now().UnixMilli()
	short := userID
	if len(short) > 8 {
		short = short[:8]
	}
	networkName := fmt.Sprintf("lab_net_%s_%d", short, now)
	suffix := fmt.Sprintf("%s_%d", short, now)
	containerName := "lab_" + suffix
	attackerName := "attacker_" + suffix
	imageTag := fmt.Sprintf("ctf-lab-%s:latest", tpl.DockerImage)

	// Image builds/pulls outlive the HTTP request.
	bctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Minute)
	defer cancel()

	if tpl.DockerContext != nil && *tpl.DockerContext != "" {
		contextPath := "/labs/" + *tpl.DockerContext
		slog.Info("building lab image", "image", imageTag, "context", contextPath)
		if err := s.docker.BuildImage(bctx, contextPath, imageTag); err != nil {
			slog.Error("failed to build lab image", "template", tpl.ID, "err", err)
			return nil, httpx.BadRequest(friendlyBuildError(tpl.Name, *tpl.DockerContext, err))
		}
	} else if !s.docker.ImageExists(bctx, tpl.DockerImage) {
		if err := s.docker.PullImage(bctx, tpl.DockerImage); err != nil {
			return nil, err
		}
	}
	finalImage := tpl.DockerImage
	if tpl.DockerContext != nil && *tpl.DockerContext != "" {
		finalImage = imageTag
	}

	// The Kali attacker image takes minutes to build, so a start never waits
	// for it: without it the terminal falls back to the target container.
	attackerReady := s.docker.ImageExists(bctx, attackerImage)
	if !attackerReady {
		go s.WarmAttackerImage(context.WithoutCancel(ctx))
	}

	networkID, err := s.docker.CreateNetwork(bctx, networkName)
	if err != nil {
		return nil, err
	}
	s.vpn.ConnectNetwork(bctx, networkID)

	created, err := s.docker.CreateContainer(bctx, docker.CreateContainerOptions{
		Image: finalImage, Name: containerName, NetworkID: networkID,
		CPULimit: tpl.CPULimit, MemoryLimit: tpl.MemoryLimit, Ports: tpl.Ports,
		// Never published on the host: the only way in is the owner's VPN tunnel.
		ExposeToHost: false,
	})
	if err != nil {
		s.vpn.DisconnectNetwork(bctx, networkID)
		s.docker.RemoveNetwork(bctx, networkID)
		return nil, err
	}

	var attackerID *string
	if attackerReady {
		cpu := tpl.CPULimit
		if cpu < 0.25 {
			cpu = 0.25
		}
		if cpu > 1 {
			cpu = 1
		}
		att, err := s.docker.CreateContainer(bctx, docker.CreateContainerOptions{
			Image: attackerImage, Name: attackerName, NetworkID: networkID,
			CPULimit: cpu, MemoryLimit: "512m", ExposeToHost: false,
		})
		if err != nil {
			slog.Warn("could not create attacker container; terminal will use target container", "err", err)
		} else {
			attackerID = &att.ContainerID
		}
	}

	expires := ExpiryFor(time.Now(), tpl.MaxTimeMinutes)
	var hostPort *int
	if created.HostPort != 0 {
		hostPort = &created.HostPort
	}
	var inst models.LabInstance
	// bctx, not ctx: if the client gave up during a long image build, the
	// containers above already exist and must still be recorded (and later
	// expired) instead of being orphaned.
	err = s.db.GetContext(bctx, &inst, `INSERT INTO lab_instances
		(user_id, template_id, container_id, attacker_container_id, network_id, vpn_ip, host_port, expires_at, status)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'running') RETURNING *`,
		userID, templateID, created.ContainerID, attackerID, networkID, created.IPAddress, hostPort, expires)
	if err != nil {
		return nil, err
	}
	s.SyncACL(bctx)
	return &inst, nil
}

// WarmAttackerImage builds the attacker image if it's missing. Called in the
// background at boot and when a start finds it missing; concurrent calls
// collapse into one build.
func (s *Service) WarmAttackerImage(ctx context.Context) {
	if !s.attackerBuilding.CompareAndSwap(false, true) {
		return
	}
	defer s.attackerBuilding.Store(false)
	if s.docker.ImageExists(ctx, attackerImage) {
		return
	}
	slog.Info("building attacker image", "image", attackerImage)
	bctx, cancel := context.WithTimeout(ctx, 60*time.Minute)
	defer cancel()
	if err := s.docker.BuildImage(bctx, attackerContext, attackerImage); err != nil {
		slog.Warn("attacker image build failed; terminal will fall back to target container", "err", err)
		return
	}
	slog.Info("attacker image ready", "image", attackerImage)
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

func (s *Service) Destroy(ctx context.Context, inst *models.LabInstance, status string) error {
	slog.Info("destroying instance", "id", inst.ID)
	dctx := context.WithoutCancel(ctx)
	if inst.AttackerContainer != nil && *inst.AttackerContainer != "" {
		s.docker.RemoveContainer(dctx, *inst.AttackerContainer)
	}
	if inst.ContainerID != nil && *inst.ContainerID != "" {
		s.docker.RemoveContainer(dctx, *inst.ContainerID)
	}
	if inst.NetworkID != nil && *inst.NetworkID != "" {
		if s.vpn != nil {
			s.vpn.DisconnectNetwork(dctx, *inst.NetworkID)
		}
		s.docker.RemoveNetwork(dctx, *inst.NetworkID)
	}
	_, err := s.db.ExecContext(dctx, `UPDATE lab_instances SET status = $2 WHERE id = $1`, inst.ID, status)
	if err != nil {
		return err
	}
	s.SyncACL(dctx)
	return nil
}

// ExpiryFor returns when an instance started at `start` must be destroyed.
func ExpiryFor(start time.Time, maxMinutes int) time.Time {
	return start.Add(time.Duration(maxMinutes) * time.Minute)
}

// ExpireOnce destroys every running instance whose expires_at has passed and
// returns how many were expired.
func (s *Service) ExpireOnce(ctx context.Context) (int, error) {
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

// RunExpirer auto-expires instances every 30 seconds.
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
		}
	}
}
