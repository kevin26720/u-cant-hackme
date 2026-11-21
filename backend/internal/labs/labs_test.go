package labs

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
	"ctf-platform/backend/internal/vpn"
)

func TestExpiryFor15Minutes(t *testing.T) {
	start := time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC)
	if got := ExpiryFor(start, 15); !got.Equal(start.Add(15 * time.Minute)) {
		t.Fatalf("got %v", got)
	}
}

func TestEarnedBoxes(t *testing.T) {
	cases := map[int]int{0: 0, 199: 0, 200: 1, 499: 1, 500: 2, 899: 2, 900: 3, 1399: 3, 1400: 4, 1999: 4, 2000: 5}
	for pts, want := range cases {
		if got := earnedBoxes(pts); got != want {
			t.Errorf("earnedBoxes(%d)=%d want %d", pts, got, want)
		}
	}
}

func TestPickByWeightReturnsOneOfTheCandidates(t *testing.T) {
	locked := []TemplateUnlock{{}, {}, {}}
	locked[0].ID, locked[0].Difficulty = "a", "easy"
	locked[1].ID, locked[1].Difficulty = "b", "hard"
	locked[2].ID, locked[2].Difficulty = "c", "insane"
	for i := 0; i < 200; i++ {
		got := pickByWeight("elite", locked)
		if got == nil || (got.ID != "a" && got.ID != "b" && got.ID != "c") {
			t.Fatalf("bad pick %+v", got)
		}
	}
	if pickByWeight("bronze", nil) != nil {
		t.Fatal("empty list must return nil")
	}
}

// The VPN only works if lab networks live in the range the OpenVPN nodes
// route and forward. These tests pin that contract across Go and the VPN config.
func TestLabSubnetsLiveInVPNRange(t *testing.T) {
	for _, n := range []int{1, 100, 254} {
		subnet, gw := docker.LabSubnet(n)
		if !strings.HasPrefix(subnet, "172.20.") || !strings.HasSuffix(subnet, ".0/24") || !strings.HasPrefix(gw, "172.20.") {
			t.Errorf("n=%d subnet=%s gw=%s outside 172.20.0.0/16", n, subnet, gw)
		}
	}
}

func TestVPNConfigMatchesLabSubnets(t *testing.T) {
	root := filepath.Join("..", "..", "..", "openvpn-cluster")
	entry, err := os.ReadFile(filepath.Join(root, "entrypoint.sh"))
	if err != nil {
		t.Skip("openvpn-cluster not found")
	}
	// tun traffic must go through the backend-managed allow-list and be
	// dropped otherwise — never a blanket ACCEPT to every lab.
	for _, want := range []string{"-A FORWARD -i tun+ -j LAB_ACL", "-A FORWARD -i tun+ -j DROP"} {
		if !strings.Contains(string(entry), want) {
			t.Errorf("entrypoint.sh missing %q", want)
		}
	}
	if strings.Contains(string(entry), "-d 172.20.0.0/16 -j ACCEPT") {
		t.Error("entrypoint.sh must not ACCEPT every tun client into all lab subnets")
	}
	for _, f := range []string{"server-node1.conf", "server-node2.conf", "server-node3.conf"} {
		b, err := os.ReadFile(filepath.Join(root, "config", f))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(b), `push "route 172.20.0.0 255.255.0.0"`) {
			t.Errorf("%s must push the 172.20.0.0/16 route to clients", f)
		}
		if !strings.Contains(string(b), "status /run/openvpn-status.log") || !strings.Contains(string(b), "status-version 3") {
			t.Errorf("%s must write the v3 status file the backend reads", f)
		}
	}
}

// fakeVPN stands in for the VPN cluster: users in `connected` have a tunnel.
type fakeVPN struct {
	connected map[string]bool
	synced    [][]vpn.Grant
	// networks the lifecycle attached to / detached from the VPN nodes
	attached, detached []string
}

func (f *fakeVPN) ActiveSession(_ context.Context, userID string) (*vpn.Session, bool) {
	if f.connected[userID] {
		return &vpn.Session{Node: "node1", TunnelIP: "10.8.1.2"}, true
	}
	return nil, false
}
func (f *fakeVPN) SyncACL(_ context.Context, g []vpn.Grant)  { f.synced = append(f.synced, g) }
func (f *fakeVPN) ConnectNetwork(_ context.Context, id string) { f.attached = append(f.attached, id) }
func (f *fakeVPN) DisconnectNetwork(_ context.Context, id string) {
	f.detached = append(f.detached, id)
}
func (f *fakeVPN) Traffic(context.Context) map[string]int64 { return nil }

func TestStartLabRequiresActiveVPN(t *testing.T) {
	s := newSvc(t)
	s.vpn = &fakeVPN{}
	user := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)

	_, err := s.StartLab(context.Background(), user, tpl, "user")
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusPreconditionFailed {
		t.Fatalf("want 412 VPN required, got %v", err)
	}
}

func TestSyncACLGrantsOnlyRunningLabs(t *testing.T) {
	s := newSvc(t)
	f := &fakeVPN{}
	s.vpn = f
	user := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)
	running := insertInstance(t, s, user, tpl, time.Now().Add(10*time.Minute), "running")
	stopped := insertInstance(t, s, user, tpl, time.Now().Add(10*time.Minute), "stopped")
	for id, ip := range map[string]string{running: "172.20.1.2", stopped: "172.20.2.2"} {
		if _, err := s.db.Exec(`UPDATE lab_instances SET vpn_ip = $2 WHERE id = $1`, id, ip); err != nil {
			t.Fatal(err)
		}
	}

	s.SyncACL(context.Background())
	if len(f.synced) != 1 {
		t.Fatalf("want 1 sync, got %d", len(f.synced))
	}
	// The test DB is shared, so only look at this user's grants.
	var got []vpn.Grant
	for _, g := range f.synced[0] {
		if g.UserID == user {
			got = append(got, g)
		}
	}
	if len(got) != 1 || got[0].TargetIP != "172.20.1.2" {
		t.Errorf("want only the running lab granted, got %+v", got)
	}
}

func newSvc(t *testing.T) *Service {
	t.Helper()
	return NewService(testutil.DB(t), nil, nil, nil, nil)
}

func insertInstance(t *testing.T, s *Service, userID, tplID string, expires time.Time, status string) string {
	t.Helper()
	var id string
	err := s.db.Get(&id, `INSERT INTO lab_instances (user_id, template_id, expires_at, status) VALUES ($1,$2,$3,$4) RETURNING id`,
		userID, tplID, expires, status)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func statusOf(t *testing.T, s *Service, id string) string {
	t.Helper()
	var st string
	if err := s.db.Get(&st, `SELECT status FROM lab_instances WHERE id = $1`, id); err != nil {
		t.Fatal(err)
	}
	return st
}

func TestExpireOnceOnlyExpiresPastDeadline(t *testing.T) {
	s := newSvc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)

	past := insertInstance(t, s, user, tpl, time.Now().Add(-1*time.Minute), "running")
	user2 := testutil.User(t, s.db, "user", true, 0)
	within := insertInstance(t, s, user2, tpl, ExpiryFor(time.Now(), 15), "running") // 15 min from now

	if _, err := s.ExpireOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, s, past); got != "expired" {
		t.Errorf("past-deadline instance status=%s want expired", got)
	}
	if got := statusOf(t, s, within); got != "running" {
		t.Errorf("in-time instance status=%s want running", got)
	}
}

func TestStartLabRejectsSecondRunningLab(t *testing.T) {
	s := newSvc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)
	insertInstance(t, s, user, tpl, time.Now().Add(10*time.Minute), "running")

	_, err := s.StartLab(context.Background(), user, tpl, "user")
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("want 400 already-running, got %v", err)
	}
}

func TestStartLabBlocksLockedTemplate(t *testing.T) {
	s := newSvc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	// An "easy" template becomes a starter lab, so the locked one must be harder.
	testutil.Template(t, s.db, "easy", 15)
	hard := testutil.Template(t, s.db, "insane", 15)

	_, err := s.StartLab(context.Background(), user, hard, "user")
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusForbidden {
		t.Fatalf("want 403 locked, got %v", err)
	}
}

func TestOpenCrateConsumesCreditsAndUnlocks(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 5)
	testutil.Template(t, s.db, "easy", 30)
	testutil.Template(t, s.db, "hard", 30)

	before, err := s.CrateStatus(ctx, user)
	if err != nil {
		t.Fatal(err)
	}
	res, err := s.OpenCrate(ctx, user, "bronze")
	if err != nil {
		t.Fatal(err)
	}
	if res.Unlocked == nil {
		t.Skip("no locked templates left in the shared test DB")
	}
	if res.Status.AvailableBoxes != before.AvailableBoxes-1 {
		t.Errorf("available %d -> %d, want -1", before.AvailableBoxes, res.Status.AvailableBoxes)
	}
	if res.Status.SpentBoxes != 1 || res.Status.OpenedBoxes != 1 {
		t.Errorf("spent=%d opened=%d want 1/1", res.Status.SpentBoxes, res.Status.OpenedBoxes)
	}
	var credits int
	if err := s.db.Get(&credits, `SELECT box_credits FROM users WHERE id = $1`, user); err != nil || credits != 5 {
		t.Errorf("box_credits=%d err=%v want 5 (cost is tracked via spentBoxes, not charged twice)", credits, err)
	}
}

func TestOpenCrateWithoutBalanceFails(t *testing.T) {
	s := newSvc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	// No points and no credits: 0 crates, so an "elite" crate (cost 3) cannot be paid.
	_, err := s.OpenCrate(context.Background(), user, "elite")
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("want 400 insufficient balance, got %v", err)
	}
}

func TestLogsOnlyForOwner(t *testing.T) {
	s := newSvc(t)
	owner := testutil.User(t, s.db, "user", true, 0)
	other := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)
	inst := insertInstance(t, s, owner, tpl, time.Now().Add(time.Hour), "running")

	_, err := s.Logs(context.Background(), other, inst, 50)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusNotFound {
		t.Fatalf("want 404 for non-owner, got %v", err)
	}
}

func TestStopOnlyOwnRunningInstance(t *testing.T) {
	s := newSvc(t)
	owner := testutil.User(t, s.db, "user", true, 0)
	other := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)
	inst := insertInstance(t, s, owner, tpl, time.Now().Add(time.Hour), "running")

	err := s.Stop(context.Background(), other, inst)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusNotFound {
		t.Fatalf("want 404, got %v", err)
	}
	if err := s.Stop(context.Background(), owner, inst); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, s, inst); got != "stopped" {
		t.Errorf("status=%s want stopped", got)
	}
}

func TestActiveReturnsNilWhenNothingRunning(t *testing.T) {
	s := newSvc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	got, err := s.Active(context.Background(), user)
	if err != nil || got != nil {
		t.Fatalf("got %v err %v, want nil,nil", got, err)
	}
}

func TestLabKeyIsStableAndHidesTheStoragePrefix(t *testing.T) {
	prefix := "challenges/tree-padding-oracle"
	dl := models.LabTemplate{DeliveryMode: "download", DockerImage: "static-artifact", ArtifactPrefix: &prefix}
	if got := labKey(dl); got != "tree-padding-oracle" {
		t.Fatalf("download key = %q, want the folder name", got)
	}
	ct := models.LabTemplate{DeliveryMode: "container", DockerImage: "idor-user-vault"}
	if got := labKey(ct); got != "idor-user-vault" {
		t.Fatalf("container key = %q, want the docker image", got)
	}
}

// Phase 9A (F7): a new player (0 points, 0 credits) has no crate, so not even a bronze one opens.
func TestNewPlayerHasNoCrates(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	st, err := s.CrateStatus(ctx, user)
	if err != nil {
		t.Fatal(err)
	}
	if st.EarnedBoxes != 0 || st.AvailableBoxes != 0 {
		t.Fatalf("new player: earned=%d available=%d, want 0/0", st.EarnedBoxes, st.AvailableBoxes)
	}
	_, err = s.OpenCrate(ctx, user, "bronze")
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("bronze crate with 0 crates: want 400, got %v", err)
	}
}
