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

	"ctf-platform/backend/internal/cosmetics"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/flags"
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

func TestPickByWeightReturnsOneOfTheCandidates(t *testing.T) {
	locked := []TemplateUnlock{{}, {}, {}}
	locked[0].ID, locked[0].Difficulty = "a", "easy"
	locked[1].ID, locked[1].Difficulty = "b", "hard"
	locked[2].ID, locked[2].Difficulty = "c", "insane"
	for i := 0; i < 200; i++ {
		got := pickByWeight(flags.ChestSpecial, locked)
		if got == nil || (got.ID != "a" && got.ID != "b" && got.ID != "c") {
			t.Fatalf("bad pick %+v", got)
		}
	}
	if pickByWeight(flags.ChestCommon, nil) != nil {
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
	ensured            []string
}

func (f *fakeVPN) ActiveSession(_ context.Context, userID string) (*vpn.Session, bool) {
	if f.connected[userID] {
		return &vpn.Session{Node: "node1", TunnelIP: "10.8.1.2"}, true
	}
	return nil, false
}
func (f *fakeVPN) SyncACL(_ context.Context, g []vpn.Grant)  { f.synced = append(f.synced, g) }
func (f *fakeVPN) ConnectNetwork(_ context.Context, id string) { f.attached = append(f.attached, id) }
func (f *fakeVPN) EnsureNetworks(_ context.Context, ids []string) { f.ensured = ids }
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

	for id, network := range map[string]string{running: "net-running", stopped: "net-stopped"} {
		if _, err := s.db.Exec(`UPDATE lab_instances SET network_id = $2 WHERE id = $1`, id, network); err != nil {
			t.Fatal(err)
		}
	}

	s.SyncACL(context.Background())
	if len(f.ensured) != 1 || f.ensured[0] != "net-running" {
		t.Fatalf("want only the running lab's network re-ensured, got %v", f.ensured)
	}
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
	conn := testutil.DB(t)
	// The CI database outlives a run: an instance left running by an earlier one would be past its deadline by
	// now, and ExpireOnce would try to tear it down with the nil Docker service of these tests.
	if _, err := conn.Exec(`UPDATE lab_instances SET status = 'expired' WHERE status = 'running'`); err != nil {
		t.Fatal(err)
	}
	return NewService(conn, nil, nil, nil, nil)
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

// grantChestTo gives the user an unopened chest of a kind (as a full-points solve would).
func grantChestTo(t *testing.T, s *Service, user, kind string) {
	t.Helper()
	tpl := testutil.Template(t, s.db, "easy", 15)
	if _, err := s.db.Exec(`INSERT INTO user_chests (user_id, template_id, kind) VALUES ($1,$2,$3)`, user, tpl, kind); err != nil {
		t.Fatal(err)
	}
}

func TestOpenCrateSpendsTheChestAndUnlocks(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	testutil.Template(t, s.db, "easy", 30)
	testutil.Template(t, s.db, "hard", 30)
	grantChestTo(t, s, user, flags.ChestCommon)
	grantChestTo(t, s, user, flags.ChestSpecial)

	res, err := s.OpenCrate(ctx, user, flags.ChestCommon)
	if err != nil {
		t.Fatal(err)
	}
	// The server draws the reward: a cosmetic or a lab. Either way exactly one chest is spent.
	if res.Unlocked == nil && res.Reward == nil {
		t.Skip("nothing left to give in the shared test DB")
	}
	if res.Status.Common != 0 || res.Status.Special != 1 || res.Status.Opened != 1 {
		t.Errorf("status after opening a common chest: %+v, want common 0 / special 1 / opened 1", res.Status)
	}
	// The same chest cannot be opened twice.
	_, err = s.OpenCrate(ctx, user, flags.ChestCommon)
	wantStatus(t, err, http.StatusBadRequest, "second common chest")
}

func TestOpenCrateRejectsOtherKinds(t *testing.T) {
	s := newSvc(t)
	user := testutil.User(t, s.db, "user", true, 0)
	for _, kind := range []string{"bronze", "silver", "elite"} {
		_, err := s.OpenCrate(context.Background(), user, kind)
		wantStatus(t, err, http.StatusBadRequest, kind+" chest")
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

// A new player has no chest, so not even a common one opens.
func TestNewPlayerHasNoChests(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	st, err := s.CrateStatus(ctx, user)
	if err != nil {
		t.Fatal(err)
	}
	if st.Common != 0 || st.Special != 0 || st.Opened != 0 {
		t.Fatalf("new player: %+v, want no chests", st)
	}
	_, err = s.OpenCrate(ctx, user, flags.ChestCommon)
	wantStatus(t, err, http.StatusBadRequest, "common chest with no chest")
}

// Redeeming: points buy chests (common 300, special 500); the points spent leave the redeemable
// balance, and a chest cannot be bought without enough of them.
func TestRedeemCrateSpendsPoints(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)

	_, err := s.RedeemCrate(ctx, user, flags.ChestCommon)
	wantStatus(t, err, http.StatusBadRequest, "common chest with 0 points")

	// 500 earned points: one common chest (300), then not enough for a second.
	tpl := testutil.Template(t, s.db, "easy", 15)
	var flagID string
	if err := s.db.Get(&flagID, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'h', 500) RETURNING id`, tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`INSERT INTO user_flags (user_id, flag_id, points_awarded) VALUES ($1, $2, 500)`, user, flagID); err != nil {
		t.Fatal(err)
	}
	st, err := s.RedeemCrate(ctx, user, flags.ChestCommon)
	if err != nil || st.Common != 1 || st.Points != 200 || st.Costs[flags.ChestCommon] != 300 {
		t.Fatalf("after redeeming a common chest: %+v %v", st, err)
	}
	_, err = s.RedeemCrate(ctx, user, flags.ChestCommon)
	wantStatus(t, err, http.StatusBadRequest, "second common chest with 200 points")
	_, err = s.RedeemCrate(ctx, user, "elite")
	wantStatus(t, err, http.StatusBadRequest, "unknown kind")
	// The ranking keeps every earned point: the spent ones are not removed from user_flags.
	var earned int
	s.db.Get(&earned, `SELECT COALESCE(SUM(points_awarded),0) FROM user_flags WHERE user_id = $1`, user)
	if earned != 500 {
		t.Fatalf("earned points changed to %d", earned)
	}
}

// The icon a community author picks is stored with the template and comes back in the listings; none
// chosen stays "" (the map then uses its per-category default). Only known artwork keys are valid.
func TestTemplateIconIsPersisted(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	with, err := s.CreateTemplate(ctx, TemplateInput{Name: "con ícono", DockerImage: "icon-a-" + t.Name(), Icon: "skull"})
	if err != nil || with.Icon != "skull" {
		t.Fatalf("create with icon: %+v %v", with, err)
	}
	without, err := s.CreateTemplate(ctx, TemplateInput{Name: "sin ícono", DockerImage: "icon-b-" + t.Name()})
	if err != nil || without.Icon != "" {
		t.Fatalf("create without icon: %+v %v", without, err)
	}
	list, err := s.Templates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, tpl := range list {
		got[tpl.ID] = tpl.Icon
	}
	if got[with.ID] != "skull" || got[without.ID] != "" {
		t.Errorf("listed icons: %q / %q, want skull / empty", got[with.ID], got[without.ID])
	}

	for _, ok := range append([]string{""}, ChallengeIcons...) {
		if !ValidIcon(ok) {
			t.Errorf("%q should be valid", ok)
		}
	}
	for _, bad := range []string{"dragon", "start", "Skull", "../x"} {
		if ValidIcon(bad) {
			t.Errorf("%q should be invalid", bad)
		}
	}
}

// ---- the server-side chest draw ----

func seedRewards(t *testing.T, s *Service) {
	t.Helper()
	if err := cosmetics.SeedCatalog(context.Background(), s.db); err != nil {
		t.Fatal(err)
	}
}

func ownedCosmetics(t *testing.T, s *Service, user string) int {
	t.Helper()
	var n int
	if err := s.db.Get(&n, `SELECT count(*) FROM user_cosmetics WHERE user_id = $1`, user); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestOpenCrateGivesACosmeticChosenByTheServerAndRecordsIt(t *testing.T) {
	s := newSvc(t)
	seedRewards(t, s)
	s.intn = func(int) int { return 0 } // first category (avatar), first item
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	grantChestTo(t, s, user, flags.ChestCommon)

	res, err := s.OpenCrate(ctx, user, flags.ChestCommon)
	if err != nil {
		t.Fatal(err)
	}
	if res.Reward == nil || res.Reward.ID != "av-1" || res.Reward.Category != cosmetics.Avatar || res.Unlocked != nil {
		t.Fatalf("reward = %+v unlocked = %+v, want the avatar av-1", res.Reward, res.Unlocked)
	}
	if res.Status.Common != 0 || res.Status.Opened != 1 {
		t.Errorf("status: %+v", res.Status)
	}
	var cat, id string
	if err := s.db.QueryRow(`SELECT reward_category, reward_id FROM user_chests WHERE user_id = $1`, user).Scan(&cat, &id); err != nil || cat != "avatar" || id != "av-1" {
		t.Fatalf("the chest must record its reward: %q %q %v", cat, id, err)
	}
	if ownedCosmetics(t, s, user) != 1 {
		t.Error("the cosmetic must be in the inventory")
	}
}

func TestOpenCrateWithoutAChestGivesNothing(t *testing.T) {
	s := newSvc(t)
	seedRewards(t, s)
	user := testutil.User(t, s.db, "user", true, 0)
	_, err := s.OpenCrate(context.Background(), user, flags.ChestSpecial)
	wantStatus(t, err, http.StatusBadRequest, "no chest")
	if ownedCosmetics(t, s, user) != 0 {
		t.Error("a failed opening must not grant anything (it is one transaction)")
	}
}

func TestOpenCrateWhenThePlayerOwnsEveryCosmeticNeverRepeats(t *testing.T) {
	s := newSvc(t)
	seedRewards(t, s)
	s.intn = func(int) int { return 0 }
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	if _, err := s.db.Exec(`INSERT INTO user_cosmetics (user_id, cosmetic_id, source)
		SELECT $1::uuid, slug, 'test' FROM cosmetic_catalog WHERE droppable AND category <> 'extra_challenge'`, user); err != nil {
		t.Fatal(err)
	}
	before := ownedCosmetics(t, s, user)
	grantChestTo(t, s, user, flags.ChestCommon)
	res, err := s.OpenCrate(ctx, user, flags.ChestCommon)
	if err != nil {
		t.Fatal(err)
	}
	if res.Reward != nil || ownedCosmetics(t, s, user) != before {
		t.Fatalf("nothing wearable is left, yet got %+v", res.Reward)
	}
	// Either another locked lab was opened (old behaviour) or the chest was kept, never lost for nothing.
	if res.Unlocked == nil && res.Status.Common != 1 {
		t.Errorf("no reward and the chest was spent: %+v", res.Status)
	}
}

func TestConcurrentOpeningsNeverGiveTheSameCosmeticTwice(t *testing.T) {
	s := newSvc(t)
	seedRewards(t, s)
	s.intn = func(int) int { return 0 } // both openings ask for the very same item
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	grantChestTo(t, s, user, flags.ChestCommon)
	grantChestTo(t, s, user, flags.ChestCommon)

	ids := make(chan string, 2)
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() {
			r, err := s.OpenCrate(ctx, user, flags.ChestCommon)
			if err != nil {
				errs <- err
				return
			}
			if r.Reward == nil {
				errs <- errors.New("no reward")
				return
			}
			ids <- r.Reward.ID
		}()
	}
	var got []string
	for i := 0; i < 2; i++ {
		select {
		case id := <-ids:
			got = append(got, id)
		case err := <-errs:
			t.Fatal(err)
		}
	}
	if got[0] == got[1] || ownedCosmetics(t, s, user) != 2 {
		t.Fatalf("two openings gave %v and %d owned, want two different items", got, ownedCosmetics(t, s, user))
	}
}
