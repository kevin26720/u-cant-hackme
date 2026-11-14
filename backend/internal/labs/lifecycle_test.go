package labs

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// fakeDocker stands in for the Docker daemon: it records every call, keeps a set of
// "running" containers and "existing" networks, and can be told to fail a step.
type fakeDocker struct {
	mu sync.Mutex
	n  int

	running  map[string]bool     // container id -> running
	networks map[string]bool     // network id -> exists
	netsOf   map[string][]string // container id -> network ids
	labels   map[string]map[string]string

	ensured  []string // build contexts passed to EnsureImage
	created  []docker.CreateContainerOptions
	removedC []string
	removedN []string

	failEnsure, failNetwork, failCreate error
}

func newFakeDocker() *fakeDocker {
	return &fakeDocker{running: map[string]bool{}, networks: map[string]bool{},
		netsOf: map[string][]string{}, labels: map[string]map[string]string{}}
}

func (f *fakeDocker) next(prefix string) string {
	f.n++
	return fmt.Sprintf("%s-%d-%d", prefix, time.Now().UnixNano(), f.n)
}

func (f *fakeDocker) EnsureImage(_ context.Context, contextPath, repo string) (string, bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ensured = append(f.ensured, contextPath)
	if f.failEnsure != nil {
		return "", false, f.failEnsure
	}
	return repo + ":fake", true, nil
}
func (f *fakeDocker) ImageExists(context.Context, string) bool { return true }
func (f *fakeDocker) PullImage(context.Context, string) error  { return nil }
func (f *fakeDocker) CreateNetwork(context.Context, string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failNetwork != nil {
		return "", f.failNetwork
	}
	id := f.next("net")
	f.networks[id] = true
	return id, nil
}
func (f *fakeDocker) CreateContainer(_ context.Context, o docker.CreateContainerOptions) (*docker.CreatedContainer, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.created = append(f.created, o)
	if f.failCreate != nil {
		return nil, f.failCreate
	}
	id := f.next("ctr")
	f.running[id] = true
	f.netsOf[id] = []string{o.NetworkID}
	f.labels[id] = o.Labels
	return &docker.CreatedContainer{ContainerID: id, IPAddress: fmt.Sprintf("172.20.%d.5", f.n%250+1)}, nil
}
func (f *fakeDocker) RemoveContainer(_ context.Context, id string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.removedC = append(f.removedC, id)
	delete(f.running, id)
}
func (f *fakeDocker) RemoveNetwork(_ context.Context, id string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.removedN = append(f.removedN, id)
	delete(f.networks, id)
}
func (f *fakeDocker) GetLogs(_ context.Context, id string, _ int) []string {
	return []string{"log of " + id}
}
func (f *fakeDocker) ListByLabel(_ context.Context, key, value string) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var ids []string
	for id, l := range f.labels {
		if l[key] == value {
			ids = append(ids, id)
		}
	}
	return ids, nil
}
func (f *fakeDocker) ContainerNetworks(_ context.Context, id string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.netsOf[id]
}
func (f *fakeDocker) IsRunning(_ context.Context, id string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.running[id]
}

// labEnv is a Service wired to fakeDocker + fakeVPN with one connected user and one
// buildable template.
type labEnv struct {
	s    *Service
	dk   *fakeDocker
	vpn  *fakeVPN
	user string
	tpl  string
}

func newLabEnv(t *testing.T) *labEnv {
	t.Helper()
	s := newSvc(t)
	dk, v := newFakeDocker(), &fakeVPN{connected: map[string]bool{}}
	s.docker, s.vpn = dk, v
	s.cfg = &config.Config{LabsPath: "/srv/labs", SharedEmptyGraceSecs: 0}
	e := &labEnv{s: s, dk: dk, vpn: v, user: testutil.User(t, s.db, "user", true, 0), tpl: testutil.Template(t, s.db, "easy", 15)}
	v.connected[e.user] = true
	// The test database is shared and persists between runs: leave no running lease behind, or
	// a later ExpireOnce test (with no Docker wired) would try to tear down these fake containers.
	t.Cleanup(func() {
		_, _ = s.db.Exec(`UPDATE lab_instances SET status = 'stopped' WHERE template_id = $1 AND status = 'running'`, e.tpl)
	})
	if _, err := s.db.Exec(`UPDATE lab_templates SET docker_context = 'demo-lab', memory_limit = '128m', cpu_limit = 0.5 WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	return e
}

func (e *labEnv) connectedUser(t *testing.T) string {
	t.Helper()
	u := testutil.User(t, e.s.db, "user", true, 0)
	e.vpn.connected[u] = true
	return u
}

func (e *labEnv) share(t *testing.T) {
	t.Helper()
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET shared = true WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
}

func leaseCount(t *testing.T, s *Service, tpl string) int {
	t.Helper()
	var n int
	if err := s.db.Get(&n, `SELECT count(*) FROM lab_instances WHERE template_id = $1`, tpl); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestStartLabCreatesIsolatedDedicatedContainer(t *testing.T) {
	e := newLabEnv(t)
	inst, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(e.dk.ensured, []string{"/srv/labs/demo-lab"}) {
		t.Errorf("build context = %v, want LABS_PATH + docker_context", e.dk.ensured)
	}
	if len(e.dk.created) != 1 {
		t.Fatalf("want 1 container, got %d", len(e.dk.created))
	}
	o := e.dk.created[0]
	if o.ExposeToHost {
		t.Error("a lab must never publish ports on the host")
	}
	if o.Labels["ctf.lab"] != "true" || o.Labels["ctf.template"] != e.tpl || o.Labels["ctf.shared"] != "" {
		t.Errorf("labels = %v", o.Labels)
	}
	if o.CPULimit != 0.5 || o.MemoryLimit != "128m" {
		t.Errorf("limits cpu=%v mem=%q, want the template's", o.CPULimit, o.MemoryLimit)
	}
	if o.Profile != docker.ProfileStandard || len(o.ExtraCaps) != 0 || o.AllowPrivilegeEscalation {
		t.Errorf("dedicated lab without labels must run the standard profile, got %+v", o)
	}
	if inst.Status != models.LabRunning || deref(inst.ContainerID) == "" || deref(inst.VpnIP) == "" || deref(inst.NetworkID) != o.NetworkID {
		t.Errorf("lease not recorded correctly: %+v", inst)
	}
	if !slices.Contains(e.vpn.attached, o.NetworkID) {
		t.Error("the lab network must be attached to the VPN nodes")
	}
	if len(e.vpn.synced) == 0 {
		t.Error("starting a lab must refresh the VPN ACL")
	}
}

func TestStartLabRollsBackWhenContainerCreationFails(t *testing.T) {
	e := newLabEnv(t)
	e.dk.failCreate = errors.New("boom")
	if _, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin); err == nil {
		t.Fatal("want error")
	}
	if len(e.dk.removedN) != 1 || len(e.dk.networks) != 0 {
		t.Errorf("network not cleaned up: removed=%v left=%v", e.dk.removedN, e.dk.networks)
	}
	if len(e.vpn.detached) != 1 {
		t.Errorf("network must be detached from the VPN nodes, got %v", e.vpn.detached)
	}
	if n := leaseCount(t, e.s, e.tpl); n != 0 {
		t.Errorf("no lease may be recorded on failure, got %d", n)
	}
}

func TestStartLabBuildFailureCreatesNothing(t *testing.T) {
	e := newLabEnv(t)
	e.dk.failEnsure = errors.New("dockerfile parse error line 3: unknown instruction: FORM")
	_, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("want 400 with a friendly build error, got %v", err)
	}
	if len(e.dk.networks) != 0 || len(e.dk.created) != 0 {
		t.Error("nothing may be created when the image does not build")
	}
}

func TestSharedLabRunsOnceAndIsHardened(t *testing.T) {
	e := newLabEnv(t)
	e.share(t)
	other := e.connectedUser(t)
	ctx := context.Background()

	a, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	b, err := e.s.StartLab(ctx, other, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if len(e.dk.created) != 1 {
		t.Fatalf("a shared lab must run one container, got %d", len(e.dk.created))
	}
	if e.dk.created[0].Profile != docker.ProfileStrict || e.dk.created[0].Labels["ctf.shared"] != "true" {
		t.Errorf("shared container must be hardened and labelled: %+v", e.dk.created[0])
	}
	if a.ID == b.ID || deref(a.ContainerID) != deref(b.ContainerID) || deref(a.VpnIP) != deref(b.VpnIP) {
		t.Errorf("want two leases on the same container: a=%+v b=%+v", a, b)
	}

	// First user leaves: the container stays for the second one.
	if err := e.s.Destroy(ctx, a, models.LabStopped); err != nil {
		t.Fatal(err)
	}
	if len(e.dk.removedC) != 0 {
		t.Fatal("container removed while another user was still on it")
	}
	// Last user leaves: parked for the grace period, not removed yet.
	if err := e.s.Destroy(ctx, b, models.LabStopped); err != nil {
		t.Fatal(err)
	}
	if len(e.dk.removedC) != 0 || e.s.emptyShared[e.tpl] == nil {
		t.Fatal("an empty shared container must be parked, not removed at once")
	}
	// Grace (0 s here) over: the reaper removes container and network.
	e.s.ReapEmptyShared(ctx)
	if len(e.dk.removedC) != 1 || len(e.dk.removedN) != 1 {
		t.Errorf("reaper must remove container and network, got c=%v n=%v", e.dk.removedC, e.dk.removedN)
	}
}

func TestSharedLabRejoinDuringGraceReusesContainer(t *testing.T) {
	e := newLabEnv(t)
	e.share(t)
	ctx := context.Background()
	a, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if err := e.s.Destroy(ctx, a, models.LabStopped); err != nil {
		t.Fatal(err)
	}
	again, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if len(e.dk.created) != 1 || deref(again.ContainerID) != deref(a.ContainerID) {
		t.Error("a user arriving during the grace period must reuse the parked container")
	}
}

func TestSharedLabDeadContainerIsRecreated(t *testing.T) {
	e := newLabEnv(t)
	e.share(t)
	ctx := context.Background()
	a, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	delete(e.dk.running, deref(a.ContainerID)) // the shared container crashed
	other := e.connectedUser(t)
	b, err := e.s.StartLab(ctx, other, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if len(e.dk.created) != 2 || deref(b.ContainerID) == deref(a.ContainerID) {
		t.Error("a dead shared container must be replaced")
	}
	if got := statusOf(t, e.s, a.ID); got != models.LabExpired {
		t.Errorf("leases on the dead container must expire, got %s", got)
	}
}

func TestDestroyDedicatedRemovesContainerAndNetwork(t *testing.T) {
	e := newLabEnv(t)
	ctx := context.Background()
	inst, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if err := e.s.Stop(ctx, e.user, inst.ID); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(e.dk.removedC, []string{deref(inst.ContainerID)}) || !slices.Equal(e.dk.removedN, []string{deref(inst.NetworkID)}) {
		t.Errorf("removed c=%v n=%v", e.dk.removedC, e.dk.removedN)
	}
	if !slices.Contains(e.vpn.detached, deref(inst.NetworkID)) {
		t.Error("network must be detached from the VPN nodes before removal")
	}
}

func TestExpireOnceRemovesTheExpiredContainer(t *testing.T) {
	e := newLabEnv(t)
	ctx := context.Background()
	inst, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.db.Exec(`UPDATE lab_instances SET expires_at = now() - interval '1 minute' WHERE id = $1`, inst.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.ExpireOnce(ctx); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, e.s, inst.ID); got != models.LabExpired {
		t.Errorf("status=%s want expired", got)
	}
	if !slices.Contains(e.dk.removedC, deref(inst.ContainerID)) {
		t.Error("expired lab container must be removed")
	}
}

func TestReconcileRemovesOnlyOrphans(t *testing.T) {
	e := newLabEnv(t)
	ctx := context.Background()
	live, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	// An orphan: a lab container with no running lease (e.g. left by a crash).
	orphan, err := e.dk.CreateContainer(ctx, docker.CreateContainerOptions{
		NetworkID: "net-orphan", Labels: map[string]string{"ctf.lab": "true"}})
	if err != nil {
		t.Fatal(err)
	}
	e.s.Reconcile(ctx)
	if slices.Contains(e.dk.removedC, deref(live.ContainerID)) {
		t.Error("reconcile removed a container that has a running lease")
	}
	if !slices.Contains(e.dk.removedC, orphan.ContainerID) || !slices.Contains(e.dk.removedN, "net-orphan") {
		t.Errorf("orphan and its network must be removed: c=%v n=%v", e.dk.removedC, e.dk.removedN)
	}
}

func TestLogsOwnerReadsDedicatedButNotShared(t *testing.T) {
	e := newLabEnv(t)
	ctx := context.Background()
	inst, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	got, err := e.s.Logs(ctx, e.user, inst.ID, 10)
	if err != nil || len(got.Lines) != 1 || got.ContainerID != deref(inst.ContainerID) {
		t.Fatalf("owner must read the logs of a dedicated lab: %+v %v", got, err)
	}
	e.share(t)
	_, err = e.s.Logs(ctx, e.user, inst.ID, 10)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusForbidden {
		t.Fatalf("shared lab logs must be 403, got %v", err)
	}
}
