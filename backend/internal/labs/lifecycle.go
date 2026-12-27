package labs

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"path"
	"strings"
	"time"

	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// emptyShared is a shared container that has no user left. It is kept for a
// short grace period so the next user to arrive joins it instead of paying a
// new start; once the grace ends (and nobody joined) it is removed.
type emptyShared struct {
	containerID string
	networkID   string
	ip          string
	flagHash    string // flag of this container (dynamic templates), handed to the next user who joins
	ramBytes    int64
	cpu         float64
	since       time.Time
}

// labRuntime is the container (and network) a lease points at.
type labRuntime struct {
	containerID string
	networkID   string
	ip          string
	// flagHash is the SHA-256 of the container's flag for dynamic templates ("" for static ones).
	// Every lease on the container stores it, so each of its users can submit that flag.
	flagHash string
}

// StartLab starts a lab for userID. Dedicated labs get their own network and
// container. A shared lab runs once: the first user creates it and the rest
// join it (a lease is just a lab_instances row pointing at the same container),
// so the VPN ACL, expiry and per-user progress all keep working per user.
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
	// A disabled template starts only for an admin (as before Phase 8H).
	if !tpl.IsActive && !models.IsStaff(role) {
		return nil, httpx.Forbidden(ErrLocked)
	}
	// Phase 8H: the skill tree's unlock rule (TemplatesWithUnlocks); admins skip it.
	if err := s.checkUnlocked(ctx, userID, role, tpl.ID); err != nil {
		return nil, err
	}
	// "Volver a jugar" a solved challenge that is not yet at its full points starts a new attempt: the
	// hints opened before are cleared so the next solve can improve the score (flags.Submit pays only
	// the improvement). At full points there is nothing left to earn, so nothing is cleared.
	if err := s.resetHintsForReplay(ctx, userID, tpl.ID); err != nil {
		return nil, err
	}
	// Container labs are only reachable through the user's own VPN tunnel,
	// so there's no point building one for a user who isn't connected.
	if s.vpn == nil {
		return nil, httpx.PreconditionFailed(ErrVPNRequired)
	}
	if _, ok := s.vpn.ActiveSession(ctx, userID); !ok {
		return nil, httpx.PreconditionFailed(ErrVPNRequired)
	}

	// A shared lab that is already up costs nothing: join it.
	if tpl.Shared {
		if rt, ok := s.findSharedRuntime(ctx, tpl.ID); ok {
			return s.insertLease(ctx, userID, tpl.ID, tpl.MaxTimeMinutes, rt)
		}
	}

	// Refuse a template whose hardening is invalid before building or creating anything
	// (buildSpec enforces the same rules; this only avoids a useless build and network).
	prof := effectiveProfile(tpl)
	if err := validateProfile(prof.profile, prof.caps, prof.tmpfs); err != nil {
		slog.Error("lab template has an invalid security profile", "template", tpl.ID, "err", err)
		return nil, httpx.BadRequest("El reto tiene una configuración de seguridad no válida; avisa a un administrador.")
	}

	// Dynamic flag: a new one for every container (a shared container's users share it). Only its
	// hash is kept; the flag itself goes to the container in CTF_FLAG and the lab's entrypoint
	// (ctf-init.sh) writes it to FlagDir. Generated before anything is created, so a bad
	// template leaves nothing behind.
	var env []string
	flagHash := ""
	if tpl.FlagMode == flags.ModeDynamic {
		if tpl.FlagBase == nil || *tpl.FlagBase == "" {
			slog.Error("dynamic lab template has no flag base", "template", tpl.ID)
			return nil, httpx.BadRequest("El reto no tiene una flag configurada; avisa a un administrador.")
		}
		flag, err := flags.Generate(*tpl.FlagBase)
		if err != nil {
			return nil, err
		}
		env = []string{"CTF_FLAG=" + flag}
		flagHash = flags.Hash(flag)
	}

	// A new container must fit in the capacity budget (see capacity.go).
	if err := s.admit(ctx, tpl.MemoryLimit, tpl.CPULimit); err != nil {
		return nil, err
	}

	now := time.Now().UnixMilli()
	short := userID
	if len(short) > 8 {
		short = short[:8]
	}
	suffix := fmt.Sprintf("%s_%d", short, now)
	networkName := "lab_net_" + suffix
	containerName := "lab_" + suffix
	if tpl.Shared {
		suffix = fmt.Sprintf("%s_%d", tpl.DockerImage, now)
		networkName = "lab_net_shared_" + suffix
		containerName = "lab_shared_" + suffix
	}

	// Image builds/pulls outlive the HTTP request.
	bctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Minute)
	defer cancel()

	finalImage := tpl.DockerImage
	if tpl.DockerContext != nil && *tpl.DockerContext != "" {
		// The object store is the source of truth; LABS_PATH is a cache (no-op when it is current).
		if s.files != nil {
			if err := s.files.Materialize(bctx, *tpl.DockerContext); err != nil {
				slog.Error("lab files unavailable", "template", tpl.ID, "err", err)
				return nil, httpx.BadRequest("No se pudieron preparar los ficheros del reto; avisa a un administrador.")
			}
		}
		contextPath := path.Join(s.labsPath(), *tpl.DockerContext)
		ref, built, err := s.docker.EnsureImage(bctx, contextPath, "ctf-lab-"+tpl.DockerImage)
		if err != nil {
			slog.Error("failed to build lab image", "template", tpl.ID, "err", err)
			return nil, httpx.BadRequest(friendlyBuildError(tpl.Name, *tpl.DockerContext, err))
		}
		if built {
			slog.Info("built lab image", "image", ref)
		}
		finalImage = ref
	} else if !s.docker.ImageExists(bctx, tpl.DockerImage) {
		if err := s.docker.PullImage(bctx, tpl.DockerImage); err != nil {
			return nil, err
		}
	}

	networkID, err := s.docker.CreateNetwork(bctx, networkName)
	if err != nil {
		return nil, err
	}
	s.vpn.ConnectNetwork(bctx, networkID)

	labels := map[string]string{"ctf.lab": "true", "ctf.template": tpl.ID}
	if tpl.Shared {
		labels["ctf.shared"] = "true"
	}
	created, err := s.docker.CreateContainer(bctx, docker.CreateContainerOptions{
		Image: finalImage, Name: containerName, NetworkID: networkID,
		CPULimit: tpl.CPULimit, MemoryLimit: tpl.MemoryLimit, Ports: tpl.Ports,
		// Never published on the host: the only way in is the owner's VPN tunnel.
		ExposeToHost:             false,
		Labels:                   labels,
		Profile:                  prof.profile,
		ExtraCaps:                prof.caps,
		AllowPrivilegeEscalation: prof.allowEscalation,
		EphemeralVolumes:         prof.tmpfs,
		Env:                      env,
		FlagTmpfs:                flagHash != "",
	})
	if err != nil {
		s.vpn.DisconnectNetwork(bctx, networkID)
		s.docker.RemoveNetwork(bctx, networkID)
		return nil, err
	}

	// bctx, not ctx: if the client gave up during a long image build, the
	// container above already exists and must still be recorded (and later
	// expired) instead of being orphaned.
	return s.insertLease(bctx, userID, tpl.ID, tpl.MaxTimeMinutes, labRuntime{
		containerID: created.ContainerID, networkID: networkID, ip: created.IPAddress, flagHash: flagHash,
	})
}

// labProfile is the hardening a template's container runs with.
type labProfile struct {
	profile         string
	caps            []string
	allowEscalation bool
	tmpfs           []string
}

// effectiveProfile is the single place that decides a lab's hardening:
//   - shared labs always run "strict" and their exceptions are ignored: one container serves
//     several users, so nobody may escalate inside it or persist changes for the others;
//   - every other lab runs what its template says ("standard" unless set otherwise). Repo labs
//     get it from their ctf.* labels (scanner); uploaded (reviewed) labs keep the defaults until
//     an admin changes them.
func effectiveProfile(t models.LabTemplate) labProfile {
	if t.Shared {
		return labProfile{profile: docker.ProfileStrict, tmpfs: t.TmpfsPaths}
	}
	p := t.SecurityProfile
	if p == "" {
		p = docker.ProfileStandard
	}
	return labProfile{profile: p, caps: t.ExtraCaps, allowEscalation: !t.NoNewPrivileges, tmpfs: t.TmpfsPaths}
}

// validateProfile checks a profile name, capability list and tmpfs paths against the
// rules docker.buildSpec enforces.
func validateProfile(profile string, caps, tmpfs []string) error {
	if err := docker.ValidateProfile(profile); err != nil {
		return err
	}
	if err := docker.ValidateCaps(caps); err != nil {
		return err
	}
	for _, p := range tmpfs {
		if err := docker.ValidateTmpfsPath(p); err != nil {
			return err
		}
	}
	return nil
}

// labsPath is where lab build contexts live (LABS_PATH, /labs inside the backend container).
func (s *Service) labsPath() string {
	if s.cfg != nil && s.cfg.LabsPath != "" {
		return s.cfg.LabsPath
	}
	return "/labs"
}

// insertLease records userID's use of rt and opens their VPN path to it.
func (s *Service) insertLease(ctx context.Context, userID, templateID string, maxMinutes int, rt labRuntime) (*models.LabInstance, error) {
	var inst models.LabInstance
	var flagHash *string
	if rt.flagHash != "" {
		flagHash = &rt.flagHash
	}
	err := s.db.GetContext(ctx, &inst, `INSERT INTO lab_instances
		(user_id, template_id, container_id, network_id, vpn_ip, expires_at, status, flag_hash)
		VALUES ($1,$2,$3,$4,$5,$6,'running',$7) RETURNING *`,
		userID, templateID, rt.containerID, rt.networkID, rt.ip, ExpiryFor(time.Now(), maxMinutes), flagHash)
	if err != nil {
		return nil, err
	}
	s.SyncACL(ctx)
	return &inst, nil
}

// findSharedRuntime returns the live container of a shared template, either one
// with users on it or one parked in its grace period. A dead container is
// cleaned up and reported as absent so the caller creates a fresh one.
func (s *Service) findSharedRuntime(ctx context.Context, templateID string) (labRuntime, bool) {
	s.mu.Lock()
	e := s.emptyShared[templateID]
	delete(s.emptyShared, templateID)
	s.mu.Unlock()
	if e != nil {
		if s.docker.IsRunning(ctx, e.containerID) {
			return labRuntime{containerID: e.containerID, networkID: e.networkID, ip: e.ip, flagHash: e.flagHash}, true
		}
		s.teardown(ctx, e.containerID, e.networkID)
	}

	var row struct {
		ContainerID string `db:"container_id"`
		NetworkID   string `db:"network_id"`
		IP          string `db:"vpn_ip"`
		FlagHash    string `db:"flag_hash"`
	}
	err := s.db.GetContext(ctx, &row, `SELECT container_id, COALESCE(network_id,'') AS network_id, COALESCE(vpn_ip,'') AS vpn_ip,
		COALESCE(flag_hash,'') AS flag_hash
		FROM lab_instances WHERE template_id = $1 AND status = 'running' AND container_id IS NOT NULL
		ORDER BY started_at LIMIT 1`, templateID)
	if err != nil {
		return labRuntime{}, false
	}
	if s.docker.IsRunning(ctx, row.ContainerID) {
		return labRuntime{containerID: row.ContainerID, networkID: row.NetworkID, ip: row.IP, flagHash: row.FlagHash}, true
	}
	// The shared container died under its users: expire their leases and clean up.
	slog.Warn("shared lab container is not running; recreating", "template", templateID, "container", row.ContainerID)
	_, _ = s.db.ExecContext(ctx, `UPDATE lab_instances SET status = 'expired' WHERE container_id = $1 AND status = 'running'`, row.ContainerID)
	s.teardown(ctx, row.ContainerID, row.NetworkID)
	s.SyncACL(ctx)
	return labRuntime{}, false
}

// teardown removes a lab container and its network.
func (s *Service) teardown(ctx context.Context, containerID, networkID string) {
	if containerID != "" {
		s.docker.RemoveContainer(ctx, containerID)
	}
	if networkID != "" {
		// Held so that a sync in flight cannot reconnect a node while the network is being removed.
		s.aclMu.Lock()
		defer s.aclMu.Unlock()
		if s.vpn != nil {
			s.vpn.DisconnectNetwork(ctx, networkID)
		}
		s.docker.RemoveNetwork(ctx, networkID)
	}
}

// Destroy ends one user's lease. The container and network go away only when
// no other user is still on them; a shared container is first parked for a
// grace period (see ReapEmptyShared).
func (s *Service) Destroy(ctx context.Context, inst *models.LabInstance, status string) error {
	slog.Info("destroying instance", "id", inst.ID)
	dctx := context.WithoutCancel(ctx)
	if _, err := s.db.ExecContext(dctx, `UPDATE lab_instances SET status = $2 WHERE id = $1`, inst.ID, status); err != nil {
		return err
	}
	defer s.SyncACL(dctx)

	containerID, networkID := deref(inst.ContainerID), deref(inst.NetworkID)
	if containerID == "" {
		s.teardown(dctx, "", networkID)
		return nil
	}
	var others int
	if err := s.db.GetContext(dctx, &others, `SELECT count(*) FROM lab_instances WHERE container_id = $1 AND status = 'running'`, containerID); err != nil {
		return err
	}
	if others > 0 {
		return nil // someone else is still solving it on the same container
	}

	var t struct {
		Shared bool    `db:"shared"`
		Memory string  `db:"memory_limit"`
		CPU    float64 `db:"cpu_limit"`
	}
	err := s.db.GetContext(dctx, &t, `SELECT shared, memory_limit, cpu_limit FROM lab_templates WHERE id = $1`, inst.TemplateID)
	if err == nil && t.Shared {
		s.mu.Lock()
		s.emptyShared[inst.TemplateID] = &emptyShared{
			containerID: containerID, networkID: networkID, ip: deref(inst.VpnIP), flagHash: deref(inst.FlagHash),
			ramBytes: docker.ParseMemory(t.Memory), cpu: t.CPU, since: time.Now(),
		}
		s.mu.Unlock()
		return nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		slog.Warn("could not read template while destroying", "template", inst.TemplateID, "err", err)
	}
	s.teardown(dctx, containerID, networkID)
	return nil
}

// DeleteResult is what DELETE /admin/templates/{id} did.
type DeleteResult struct {
	TemplateID       string   `json:"template_id"`
	Name             string   `json:"name"`
	AlreadyDeleted   bool     `json:"already_deleted"`
	StoppedInstances int      `json:"stopped_instances"`
	RemovedFiles     []string `json:"removed_files"`
	KeptFiles        []string `json:"kept_files,omitempty"` // still used by another template
}

// DeleteTemplate deletes a template logically:
//  1. marks it deleted (deleted_at, is_active=false), so it is no longer listed, started or submitted;
//  2. stops every running lease on it and removes its containers, a parked shared one included;
//  3. removes its files: labs/<docker_context>/ (object store + cache) and challenges/<prefix>/ for
//     downloads, unless another live template uses the same files.
//
// The row, its flags and every user_flags row stay, so points already earned (and the ranking) do not
// change. Calling it again on a deleted template retries steps 2-3 (e.g. after the object store failed).
// It holds startMu, so it waits for a StartLab in progress (at most one image build) and no new lease
// can appear between steps 1 and 2.
func (s *Service) DeleteTemplate(ctx context.Context, id string) (*DeleteResult, error) {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	ctx = context.WithoutCancel(ctx) // a client that hangs up must not leave the delete half done

	t, err := s.rawTemplate(ctx, id)
	if err != nil {
		return nil, err
	}
	res := &DeleteResult{TemplateID: t.ID, Name: t.Name, AlreadyDeleted: t.DeletedAt != nil, RemovedFiles: []string{}}
	if _, err := s.db.ExecContext(ctx, `UPDATE lab_templates SET deleted_at = COALESCE(deleted_at, now()), is_active = false
		WHERE id = $1`, t.ID); err != nil {
		return res, err
	}

	var leases []models.LabInstance
	if err := s.db.SelectContext(ctx, &leases, `SELECT * FROM lab_instances WHERE template_id = $1 AND status = 'running'`, t.ID); err != nil {
		return res, err
	}
	for i := range leases {
		if err := s.Destroy(ctx, &leases[i], models.LabStopped); err != nil {
			return res, fmt.Errorf("stop instance %s: %w", leases[i].ID, err)
		}
		res.StoppedInstances++
	}
	// Destroy parks the last shared container for its grace period: remove it now.
	s.mu.Lock()
	parked := s.emptyShared[t.ID]
	delete(s.emptyShared, t.ID)
	s.mu.Unlock()
	if parked != nil {
		s.teardown(ctx, parked.containerID, parked.networkID)
	}

	if s.files == nil {
		return res, nil
	}
	if c := deref(t.DockerContext); c != "" {
		used, err := s.filesInUse(ctx, t.ID, "docker_context", c)
		if err != nil {
			return res, err
		}
		if used {
			res.KeptFiles = append(res.KeptFiles, "labs/"+c+"/")
		} else {
			if err := s.files.Remove(ctx, c); err != nil {
				return res, fmt.Errorf("remove lab files labs/%s/: %w", c, err)
			}
			res.RemovedFiles = append(res.RemovedFiles, "labs/"+c+"/")
		}
	}
	if p := strings.TrimSuffix(deref(t.ArtifactPrefix), "/"); p != "" {
		used, err := s.filesInUse(ctx, t.ID, "artifact_prefix", p)
		if err != nil {
			return res, err
		}
		if used {
			res.KeptFiles = append(res.KeptFiles, p+"/")
		} else {
			// The trailing slash keeps challenges/foo from also matching challenges/foo-2.
			if _, err := s.files.RemovePrefix(ctx, p+"/"); err != nil {
				return res, fmt.Errorf("remove challenge files %s/: %w", p, err)
			}
			res.RemovedFiles = append(res.RemovedFiles, p+"/")
		}
	}
	return res, nil
}

// filesInUse reports whether a live template other than id points at the same files.
func (s *Service) filesInUse(ctx context.Context, id, column, value string) (bool, error) {
	var used bool
	q := `SELECT EXISTS(SELECT 1 FROM lab_templates WHERE id <> $1 AND deleted_at IS NULL AND ` + column + ` = $2)`
	if column == "artifact_prefix" {
		q = `SELECT EXISTS(SELECT 1 FROM lab_templates WHERE id <> $1 AND deleted_at IS NULL
			AND rtrim(artifact_prefix, '/') = $2)`
	}
	err := s.db.GetContext(ctx, &used, q, id, value)
	return used, err
}

// ReapEmptyShared removes shared containers that stayed empty past the grace period.
func (s *Service) ReapEmptyShared(ctx context.Context) {
	grace := 120 * time.Second
	if s.cfg != nil {
		grace = time.Duration(s.cfg.SharedEmptyGraceSecs) * time.Second
	}
	s.mu.Lock()
	var due []*emptyShared
	for tid, e := range s.emptyShared {
		if time.Since(e.since) >= grace {
			due = append(due, e)
			delete(s.emptyShared, tid)
		}
	}
	s.mu.Unlock()
	for _, e := range due {
		slog.Info("removing empty shared lab", "container", e.containerID)
		s.teardown(ctx, e.containerID, e.networkID)
	}
}

// Reconcile removes lab containers (and their networks) that no running lease
// points at: leftovers of a crash or restart. Call once at boot.
func (s *Service) Reconcile(ctx context.Context) {
	ids, err := s.docker.ListByLabel(ctx, "ctf.lab", "true")
	if err != nil {
		slog.Warn("reconcile: could not list lab containers", "err", err)
		return
	}
	for _, id := range ids {
		var n int
		if err := s.db.GetContext(ctx, &n, `SELECT count(*) FROM lab_instances WHERE container_id = $1 AND status = 'running'`, id); err != nil || n > 0 {
			continue
		}
		slog.Info("reconcile: removing orphaned lab container", "container", id[:12])
		nets := s.docker.ContainerNetworks(ctx, id)
		s.docker.RemoveContainer(ctx, id)
		for _, nid := range nets {
			if s.vpn != nil {
				s.vpn.DisconnectNetwork(ctx, nid)
			}
			s.docker.RemoveNetwork(ctx, nid)
		}
	}
}
