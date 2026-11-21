//go:build integration

// Integration (IT) and load (LOAD) tests against a real Docker daemon. Run with
// scripts/infra-tests/it-test.sh, which puts the test container on the docker_control network so
// every call goes through the same restricted docker-socket-proxy the backend uses.
//
// The VPN is replaced by fakeVPN: these tests check containers, profiles, flags and capacity, not
// the VPN. Lab-to-lab isolation in the real topology (VPN nodes attached) is tested by
// scripts/infra-tests/sec-probes.sh.
//
// Safety: the tests only remove what they created (by container/network id). They never call
// Reconcile or sweep by the ctf.lab label: the daemon is shared with the development stack.
package labs

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/network"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/scanner"
	"ctf-platform/backend/internal/testutil"
)

// Every scanner-managed repo lab: the 15 that worked at baseline
// (docs/infra-docker/evidence/phase0/BASELINE.md) plus the 13 fixed in Phase 7. The uploaded
// (reviewed-*) labs are not managed by the scanner and are covered by triage-labs.sh instead.
const defaultITLabs = "basic-web,command-injection,csrf-account-takeover,endpoint-enumeration,file-upload," +
	"idor-user-vault,insecure-deserialization,jwt-bypass,prompt-injection-01,rce-chain-final," +
	"security-headers-audit,ssrf-internal-probe,ssti-template-vault,xss-attack,xxe-file-disclosure," +
	"blind-sqli-1,blind-sqli-dark-side,sql-injection,sqli-lab,hackers-haven-sqli,crypto-starter," +
	"caesars-cipher,broken-aes,digital-footprint,forensic-file-analysis,test-dup-a,test-dup-b,priv-escalation"

type itEnv struct {
	s     *Service
	dk    *docker.Service
	fl    *flags.Service
	vpn   *fakeVPN
	tpl   map[string]models.LabTemplate // by docker_context
	start counts
	// networks present before the test (by id)
	netsBefore map[string]bool
}

// counts is what the TEST left on the daemon, so the development stack's own activity (its
// expirer, a shared container reaped meanwhile) cannot make the check flaky:
//   - containers labelled with one of the test database's template ids (the dev stack's templates
//     have other ids);
//   - lab networks that did not exist when the test started.
type counts struct{ containers, networks int }

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func newITEnv(t *testing.T, cfg *config.Config) *itEnv {
	t.Helper()
	conn := testutil.DB(t)
	dk, err := docker.New(env("DOCKER_HOST", "tcp://dockerproxy:2375"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := dk.Client().Ping(context.Background()); err != nil {
		t.Skipf("docker daemon unavailable: %v", err)
	}
	labsRoot := env("IT_LABS_PATH", "/repo/labs")
	if err := scanner.New(conn, labsRoot).Sync(context.Background()); err != nil {
		t.Fatal(err)
	}
	if cfg == nil {
		cfg = &config.Config{}
	}
	cfg.LabsPath = labsRoot
	if cfg.MaxConcurrentBuilds == 0 {
		cfg.MaxConcurrentBuilds = 2
	}
	s := NewService(conn, dk, nil, nil, cfg)
	v := &fakeVPN{connected: map[string]bool{}}
	s.vpn = v
	e := &itEnv{s: s, dk: dk, fl: flags.NewService(conn, bitacora.NewService(conn)), vpn: v, tpl: map[string]models.LabTemplate{}}
	var tpls []models.LabTemplate
	if err := conn.Select(&tpls, `SELECT * FROM lab_templates WHERE is_active AND delivery_mode = 'container' AND docker_context IS NOT NULL`); err != nil {
		t.Fatal(err)
	}
	for _, tp := range tpls {
		e.tpl[*tp.DockerContext] = tp
	}
	e.netsBefore = map[string]bool{}
	for _, id := range e.labNetworks(t) {
		e.netsBefore[id] = true
	}
	e.start = e.count(t)
	return e
}

func (e *itEnv) labNetworks(t *testing.T) []string {
	t.Helper()
	ns, err := e.dk.Client().NetworkList(context.Background(), network.ListOptions{Filters: filters.NewArgs(filters.Arg("name", "lab_net_"))})
	if err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 0, len(ns))
	for _, n := range ns {
		ids = append(ids, n.ID)
	}
	return ids
}

// count returns the lab containers and lab networks that belong to this test (see counts).
func (e *itEnv) count(t *testing.T) counts {
	t.Helper()
	ours := map[string]bool{}
	for _, tp := range e.tpl {
		ours[tp.ID] = true
	}
	cs, err := e.dk.Client().ContainerList(context.Background(), container.ListOptions{All: true, Filters: filters.NewArgs(filters.Arg("label", "ctf.lab=true"))})
	if err != nil {
		t.Fatal(err)
	}
	var c counts
	for _, x := range cs {
		if ours[x.Labels["ctf.template"]] {
			c.containers++
		}
	}
	for _, id := range e.labNetworks(t) {
		if !e.netsBefore[id] {
			c.networks++
		}
	}
	return c
}

func (e *itEnv) user(t *testing.T) string {
	t.Helper()
	u := testutil.User(t, e.s.db, models.RoleAdmin, true, 0)
	e.vpn.connected[u] = true
	return u
}

// stopAll ends every running lease of the given users (cleanup; the test DB persists).
func (e *itEnv) stopAll(t *testing.T, users ...string) {
	t.Helper()
	for _, u := range users {
		if inst, _ := e.s.runningInstance(context.Background(), u); inst != nil {
			if err := e.s.Destroy(context.Background(), inst, models.LabStopped); err != nil {
				t.Errorf("cleanup: %v", err)
			}
		}
	}
}

// containerFlag reads the flag the lab process sees: the ctf-init file, else CTF_FLAG of PID 1.
func (e *itEnv) containerFlag(ctx context.Context, id string) (string, error) {
	out, err := docker.Exec(ctx, e.dk.Client(), id, []string{"sh", "-c",
		`cat /run/ctf/flag 2>/dev/null || tr "\0" "\n" < /proc/1/environ | sed -n "s/^CTF_FLAG=//p"`}, "")
	return strings.TrimSpace(out), err
}

func capsWithPrefix(cs []string) []string {
	out := make([]string, 0, len(cs))
	for _, c := range cs {
		out = append(out, "CAP_"+docker.NormalizeCap(c))
	}
	sort.Strings(out)
	return out
}

// checkSpec compares the container's real configuration with what the template's profile requires.
func (e *itEnv) checkSpec(t *testing.T, ctx context.Context, tpl models.LabTemplate, id string) {
	t.Helper()
	info, err := e.dk.Client().ContainerInspect(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	hc := info.HostConfig
	prof := effectiveProfile(tpl)
	strict := prof.profile == docker.ProfileStrict
	if !slices.Equal(hc.CapDrop, []string{"ALL"}) {
		t.Errorf("CapDrop = %v", hc.CapDrop)
	}
	got := capsWithPrefix(hc.CapAdd)
	want := capsWithPrefix(append([]string{"NET_BIND_SERVICE"}, prof.caps...))
	want = slices.Compact(want)
	if !slices.Equal(got, want) {
		t.Errorf("CapAdd = %v, want %v", got, want)
	}
	if nnp := slices.Contains(hc.SecurityOpt, "no-new-privileges:true"); nnp == prof.allowEscalation {
		t.Errorf("no-new-privileges = %v, profile allows escalation = %v", nnp, prof.allowEscalation)
	}
	if hc.ReadonlyRootfs != strict {
		t.Errorf("ReadonlyRootfs = %v, want %v", hc.ReadonlyRootfs, strict)
	}
	wantPids := int64(512)
	if strict {
		wantPids = 256
	}
	if hc.PidsLimit == nil || *hc.PidsLimit != wantPids {
		t.Errorf("PidsLimit = %v, want %d", hc.PidsLimit, wantPids)
	}
	if mem := docker.ParseMemory(tpl.MemoryLimit); hc.Memory != mem || hc.MemorySwap != mem {
		t.Errorf("Memory/MemorySwap = %d/%d, want %d/%d", hc.Memory, hc.MemorySwap, mem, mem)
	}
	if hc.NanoCPUs != int64(tpl.CPULimit*1e9) {
		t.Errorf("NanoCPUs = %d", hc.NanoCPUs)
	}
	if hc.Privileged || len(hc.PortBindings) != 0 || len(hc.Binds) != 0 || len(hc.Mounts) != 0 {
		t.Errorf("privileged=%v ports=%v binds=%v mounts=%v", hc.Privileged, hc.PortBindings, hc.Binds, hc.Mounts)
	}
	if dyn := tpl.FlagMode == flags.ModeDynamic; dyn != (hc.Tmpfs[docker.FlagDir] != "") {
		t.Errorf("flag tmpfs present=%v, dynamic=%v", hc.Tmpfs[docker.FlagDir] != "", dyn)
	}
	nw, err := e.dk.Client().NetworkInspect(ctx, string(hc.NetworkMode), network.InspectOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !nw.Internal || !strings.HasPrefix(nw.IPAM.Config[0].Subnet, docker.LabSubnetPrefix+".") {
		t.Errorf("lab network internal=%v subnet=%v", nw.Internal, nw.IPAM.Config)
	}
	if info.State == nil || !info.State.Running {
		t.Errorf("container not running: %+v", info.State)
	}
}

func (e *itEnv) gone(t *testing.T, ctx context.Context, containerID, networkID string) {
	t.Helper()
	if _, err := e.dk.Client().ContainerInspect(ctx, containerID); err == nil {
		t.Errorf("container %s still exists after Destroy", containerID[:12])
	}
	if _, err := e.dk.Client().NetworkInspect(ctx, networkID, network.InspectOptions{}); err == nil {
		t.Errorf("network %s still exists after Destroy", networkID[:12])
	}
}

// TestIntegrationLabs: every working repo lab, started through the real lifecycle.
func TestIntegrationLabs(t *testing.T) {
	e := newITEnv(t, nil)
	ctx := context.Background()
	for _, slug := range strings.Split(env("IT_LABS", defaultITLabs), ",") {
		t.Run(slug, func(t *testing.T) {
			tpl, ok := e.tpl[slug]
			if !ok {
				t.Fatalf("template %s not loaded by the scanner", slug)
			}
			u1, u2 := e.user(t), e.user(t)
			defer e.stopAll(t, u1, u2)

			first, err := e.s.StartLab(ctx, u1, tpl.ID, models.RoleAdmin)
			if err != nil {
				t.Fatalf("start: %v", err)
			}
			time.Sleep(3 * time.Second) // let the entrypoint write the flag
			e.checkSpec(t, ctx, tpl, *first.ContainerID)

			f1, err := e.containerFlag(ctx, *first.ContainerID)
			if err != nil || f1 == "" {
				t.Fatalf("flag not readable in the container: %q %v", f1, err)
			}
			if tpl.FlagMode == flags.ModeDynamic {
				if first.FlagHash == nil || *first.FlagHash != flags.Hash(f1) {
					t.Fatalf("container flag does not match the instance hash")
				}
			} else {
				var n int
				_ = e.s.db.Get(&n, `SELECT count(*) FROM flags WHERE template_id = $1 AND flag_hash = $2`, tpl.ID, flags.Hash(f1))
				if n != 1 {
					t.Fatalf("static lab: container flag does not match the registered hash")
				}
			}

			if err := e.s.Destroy(ctx, first, models.LabStopped); err != nil {
				t.Fatal(err)
			}
			e.gone(t, ctx, *first.ContainerID, *first.NetworkID)
			if tpl.FlagMode != flags.ModeDynamic {
				return
			}

			// Second start of the same user: a different flag. Another user: another flag; their
			// flags are not interchangeable.
			again, err := e.s.StartLab(ctx, u1, tpl.ID, models.RoleAdmin)
			if err != nil {
				t.Fatal(err)
			}
			other, err := e.s.StartLab(ctx, u2, tpl.ID, models.RoleAdmin)
			if err != nil {
				t.Fatal(err)
			}
			time.Sleep(3 * time.Second)
			fa, _ := e.containerFlag(ctx, *again.ContainerID)
			fo, _ := e.containerFlag(ctx, *other.ContainerID)
			if fa == "" || fa == f1 || fo == "" || fo == fa {
				t.Fatalf("flags must differ per start: first=%t again=%t other=%t", f1 != "", fa != "", fo != "")
			}
			_, err = e.fl.Submit(ctx, u2, "user", flags.SubmitRequest{TemplateID: tpl.ID, Flag: fa})
			var he *httpx.Error
			if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
				t.Errorf("another user's flag must be rejected, got %v", err)
			}
			if _, err := e.fl.Submit(ctx, u2, "user", flags.SubmitRequest{TemplateID: tpl.ID, Flag: fo}); err != nil {
				t.Errorf("own flag must be accepted: %v", err)
			}
		})
	}
	if got := e.count(t); got != e.start {
		t.Errorf("daemon not left as found: lab containers/networks %v -> %v", e.start, got)
	}
}

// TestIntegrationSharedStrict: one shared container for two users, strict profile, removed after the grace.
func TestIntegrationSharedStrict(t *testing.T) {
	e := newITEnv(t, nil)
	ctx := context.Background()
	slug := env("IT_SHARED_LAB", "basic-web")
	tpl := e.tpl[slug]
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET shared = true WHERE id = $1`, tpl.ID); err != nil {
		t.Fatal(err)
	}
	defer e.s.db.Exec(`UPDATE lab_templates SET shared = false WHERE id = $1`, tpl.ID)
	tpl.Shared = true
	u1, u2 := e.user(t), e.user(t)
	defer e.stopAll(t, u1, u2)
	a, err := e.s.StartLab(ctx, u1, tpl.ID, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	b, err := e.s.StartLab(ctx, u2, tpl.ID, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if *a.ContainerID != *b.ContainerID || deref(a.FlagHash) != deref(b.FlagHash) {
		t.Fatal("both users must share one container and its flag")
	}
	time.Sleep(3 * time.Second)
	e.checkSpec(t, ctx, tpl, *a.ContainerID) // strict: read-only, 256 PIDs
	if _, err := docker.Exec(ctx, e.dk.Client(), *a.ContainerID, []string{"sh", "-c", "echo x > /app/pwned"}, ""); err == nil {
		t.Error("a shared container's root fs must be read-only")
	}
	for _, l := range []*models.LabInstance{a, b} {
		if err := e.s.Destroy(ctx, l, models.LabStopped); err != nil {
			t.Fatal(err)
		}
	}
	e.s.ReapEmptyShared(ctx) // grace 0 in this config
	e.gone(t, ctx, *a.ContainerID, *a.NetworkID)
	if got := e.count(t); got != e.start {
		t.Errorf("daemon not left as found: %v -> %v", e.start, got)
	}
}

// TestIntegrationLoad (LOAD): N users start the same lab at the same moment, for each N in LOAD_N
// (e.g. "5,10,20,40"), with the capacity controller ON (same limits as docker-compose.yml).
// Prints one LOAD line per N for the report. Starts are serialised by startMu inside StartLab, so
// the line also gives the service time (gap between consecutive completions) to tell queueing
// apart from the start itself.
func TestIntegrationLoad(t *testing.T) {
	ns := os.Getenv("LOAD_N")
	if ns == "" {
		t.Skip("set LOAD_N (e.g. 5,10,20,40)")
	}
	e := newITEnv(t, &config.Config{CapacityPct: 80, PlatformReserveRAMMB: 6144, PlatformReserveCPU: 2, CPUOvercommit: 2.5, MaxConcurrentBuilds: 2})
	ctx := context.Background()
	slug := env("LOAD_LAB", "idor-user-vault")
	tpl := e.tpl[slug]
	totalRAM, cpus, _ := hostResources()
	ramB, cpuB := Budgets(totalRAM, cpus, e.s.limits)
	t.Logf("LOAD host: RAM=%d MiB cpus=%d -> lab budget RAM=%d MiB CPU=%.2f (x%.1f overcommit); lab %s = %s / %.2f CPU",
		totalRAM>>20, cpus, ramB>>20, cpuB, e.s.limits.Overcommit, slug, tpl.MemoryLimit, tpl.CPULimit)

	// Warm the image cache so the numbers measure starts, not a build.
	w := e.user(t)
	if inst, err := e.s.StartLab(ctx, w, tpl.ID, models.RoleAdmin); err != nil {
		t.Fatalf("warm-up: %v", err)
	} else if err := e.s.Destroy(ctx, inst, models.LabStopped); err != nil {
		t.Fatal(err)
	}

	for _, part := range strings.Split(ns, ",") {
		n, _ := strconv.Atoi(strings.TrimSpace(part))
		t.Run(fmt.Sprintf("N=%d", n), func(t *testing.T) {
			users := make([]string, n)
			for i := range users {
				users[i] = e.user(t)
			}
			type result struct {
				dur  time.Duration
				done time.Time
				err  error
				inst *models.LabInstance
			}
			res := make([]result, n)
			var wg sync.WaitGroup
			gate := make(chan struct{})
			t0 := time.Now()
			for i := range users {
				wg.Add(1)
				go func(i int) {
					defer wg.Done()
					<-gate
					s := time.Now()
					inst, err := e.s.StartLab(ctx, users[i], tpl.ID, models.RoleAdmin)
					res[i] = result{time.Since(s), time.Now(), err, inst}
				}(i)
			}
			close(gate)
			wg.Wait()
			wall := time.Since(t0)

			var ok, cap503, other int
			var durs []time.Duration
			var dones []time.Time
			for _, r := range res {
				var he *httpx.Error
				switch {
				case r.err == nil:
					ok++
					durs = append(durs, r.dur)
					dones = append(dones, r.done)
				case errors.As(r.err, &he) && he.Status == http.StatusServiceUnavailable:
					cap503++
				default:
					other++
					t.Logf("start error: %v", r.err)
				}
			}
			sort.Slice(durs, func(i, j int) bool { return durs[i] < durs[j] })
			sort.Slice(dones, func(i, j int) bool { return dones[i].Before(dones[j]) })
			pct := func(p float64) time.Duration {
				if len(durs) == 0 {
					return 0
				}
				return durs[int(p*float64(len(durs)-1))]
			}
			var svc []time.Duration
			for i := 1; i < len(dones); i++ {
				svc = append(svc, dones[i].Sub(dones[i-1]))
			}
			sort.Slice(svc, func(i, j int) bool { return svc[i] < svc[j] })
			svcMed := time.Duration(0)
			if len(svc) > 0 {
				svcMed = svc[len(svc)/2]
			}
			running := e.count(t).containers - e.start.containers

			// Teardown, then the daemon must be back to where it was.
			td := time.Now()
			for _, r := range res {
				if r.inst != nil {
					if err := e.s.Destroy(ctx, r.inst, models.LabStopped); err != nil {
						t.Errorf("destroy: %v", err)
					}
				}
			}
			teardown := time.Since(td)
			after := e.count(t)
			fmt.Printf("LOAD N=%d started=%d rejected_503=%d failed=%d running_at_peak=%d p50=%s p95=%s max=%s service_time_median=%s wall=%s teardown=%s leftover_containers=%d leftover_networks=%d\n",
				n, ok, cap503, other, running, pct(0.5).Round(time.Millisecond), pct(0.95).Round(time.Millisecond),
				pct(1).Round(time.Millisecond), svcMed.Round(time.Millisecond), wall.Round(time.Millisecond),
				teardown.Round(time.Millisecond), after.containers-e.start.containers, after.networks-e.start.networks)
			if other > 0 {
				t.Errorf("%d starts failed for a reason other than capacity", other)
			}
			if after != e.start {
				t.Errorf("leftovers after teardown: %v -> %v", e.start, after)
			}
		})
	}
}
