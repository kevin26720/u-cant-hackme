//go:build integration

package labs

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/network"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/models"
)

// loadgenImage runs the traffic generator. It is an allowlisted base image that the labs already use,
// so it is normally present on the daemon.
const loadgenImage = "python:3.11-slim-bookworm"

// loadgenScript simulates `users` players using the lab at the same time: one thread per player, each
// one in a loop of GET <path> (or POST <body>, form-encoded, when body is not empty) + think time,
// for `secs` seconds. Prints one JSON line with the totals. Standard library only.
const loadgenScript = `
import json, sys, threading, time, urllib.request, urllib.error, socket
ip, users, secs, think_ms, path = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
body = sys.argv[6].encode() if len(sys.argv) > 6 and sys.argv[6] else None
lat, errs, lock = [], {}, threading.Lock()
stop = time.time() + secs
def player():
    while time.time() < stop:
        t = time.time()
        try:
            with urllib.request.urlopen("http://%s%s" % (ip, path), data=body, timeout=10) as r:
                r.read()
            with lock: lat.append(time.time() - t)
        except urllib.error.HTTPError as e:
            if e.code < 400:
                with lock: lat.append(time.time() - t)
            else:
                with lock: errs["http_%d" % e.code] = errs.get("http_%d" % e.code, 0) + 1
        except Exception as e:
            k = type(getattr(e, "reason", e)).__name__
            with lock: errs[k] = errs.get(k, 0) + 1
        if think_ms: time.sleep(think_ms / 1000.0)
th = [threading.Thread(target=player) for _ in range(users)]
t0 = time.time()
for x in th: x.start()
for x in th: x.join()
wall = time.time() - t0
lat.sort()
p = lambda q: round(lat[int(q * (len(lat) - 1))] * 1000, 1) if lat else 0
n_err = sum(errs.values())
print("LOADGEN " + json.dumps({"ok": len(lat), "errors": n_err, "error_kinds": errs,
    "rps": round(len(lat) / wall, 1), "p50_ms": p(0.5), "p95_ms": p(0.95), "p99_ms": p(0.99), "max_ms": p(1.0),
    "error_pct": round(100.0 * n_err / max(1, len(lat) + n_err), 2)}))
`

type loadgenResult struct {
	OK         int            `json:"ok"`
	Errors     int            `json:"errors"`
	ErrorKinds map[string]int `json:"error_kinds"`
	RPS        float64        `json:"rps"`
	P50        float64        `json:"p50_ms"`
	P95        float64        `json:"p95_ms"`
	P99        float64        `json:"p99_ms"`
	Max        float64        `json:"max_ms"`
	ErrorPct   float64        `json:"error_pct"`
}

// TestIntegrationSharedLoad (LOAD-SHARED): for each N in LOAD_SHARED_N (e.g. "10,25,50,100"), N users
// join ONE shared lab at the same moment, then N simulated players use it at the same time for
// LOAD_SHARED_SECS seconds (LOAD_SHARED_THINK_MS between requests; 0 = stress), while the container's
// memory, PIDs and CPU are sampled. Checks: one container and one flag for everybody, the capacity
// commitment counts it once, nothing is OOM-killed, the lab still answers afterwards, nothing is left
// after teardown. Prints one LOAD-SHARED line per N for the report.
//
// Limits of the method: the VPN is the fakeVPN (joining costs no ACL sync here, see LOAD), and the
// traffic comes from one generator container on the lab network, not from N separate tunnels.
func TestIntegrationSharedLoad(t *testing.T) {
	ns := env("LOAD_SHARED_N", "")
	if ns == "" {
		t.Skip("set LOAD_SHARED_N (e.g. 10,25,50,100)")
	}
	secs := env("LOAD_SHARED_SECS", "30")
	think := env("LOAD_SHARED_THINK_MS", "1000")
	path := env("LOAD_SHARED_PATH", "/")
	body := env("LOAD_SHARED_BODY", "") // e.g. "username=a&password=b": POST, so a SQLi lab runs its query
	e := newITEnv(t, &config.Config{CapacityPct: 80, PlatformReserveRAMMB: 6144, PlatformReserveCPU: 2, CPUOvercommit: 2.5, MaxConcurrentBuilds: 2})
	ctx := context.Background()
	cli := e.dk.Client()
	slug := env("LOAD_SHARED_LAB", "basic-web")
	tpl := e.tpl[slug]
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET shared = true WHERE id = $1`, tpl.ID); err != nil {
		t.Fatal(err)
	}
	defer e.s.db.Exec(`UPDATE lab_templates SET shared = false WHERE id = $1`, tpl.ID)
	tpl.Shared = true
	if !e.dk.ImageExists(ctx, loadgenImage) {
		if err := e.dk.PullImage(ctx, loadgenImage); err != nil {
			t.Fatalf("load generator image: %v", err)
		}
	}
	t.Logf("LOAD-SHARED lab=%s memory=%s cpu=%.2f secs=%s think_ms=%s path=%s post=%t", slug, tpl.MemoryLimit, tpl.CPULimit, secs, think, path, body != "")

	for _, part := range strings.Split(ns, ",") {
		n, _ := strconv.Atoi(strings.TrimSpace(part))
		t.Run(fmt.Sprintf("N=%d", n), func(t *testing.T) {
			users := make([]string, n)
			for i := range users {
				users[i] = e.user(t)
			}
			defer e.stopAll(t, users...)

			// 1. N users join at the same moment.
			insts := make([]*models.LabInstance, n)
			durs := make([]time.Duration, n)
			errs := make([]error, n)
			var wg sync.WaitGroup
			gate := make(chan struct{})
			for i := range users {
				wg.Add(1)
				go func(i int) {
					defer wg.Done()
					<-gate
					s := time.Now()
					insts[i], errs[i] = e.s.StartLab(ctx, users[i], tpl.ID, models.RoleAdmin)
					durs[i] = time.Since(s)
				}(i)
			}
			t0 := time.Now()
			close(gate)
			wg.Wait()
			joinWall := time.Since(t0)
			containers, hashes, failed := map[string]bool{}, map[string]bool{}, 0
			for i, err := range errs {
				if err != nil {
					failed++
					t.Logf("join error: %v", err)
					continue
				}
				containers[deref(insts[i].ContainerID)] = true
				hashes[deref(insts[i].FlagHash)] = true
			}
			if failed > 0 || len(containers) != 1 || len(hashes) != 1 {
				t.Fatalf("expected every user on one container with one flag: failed=%d containers=%d flags=%d", failed, len(containers), len(hashes))
			}
			sort.Slice(durs, func(i, j int) bool { return durs[i] < durs[j] })
			cid := deref(insts[0].ContainerID)
			ram, _, err := e.s.committed(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if ram != docker.ParseMemory(tpl.MemoryLimit) {
				t.Errorf("capacity must count the shared container once: committed %d bytes, template %s", ram, tpl.MemoryLimit)
			}

			// 2. N players use it at the same time; sample the lab container meanwhile.
			ci, err := cli.ContainerInspect(ctx, cid)
			if err != nil {
				t.Fatal(err)
			}
			netID, labIP := deref(insts[0].NetworkID), ""
			for _, ep := range ci.NetworkSettings.Networks {
				if ep.NetworkID == netID {
					labIP = ep.IPAddress
				}
			}
			time.Sleep(3 * time.Second) // let the lab's entrypoint finish
			gen, err := cli.ContainerCreate(ctx,
				&container.Config{Image: loadgenImage, Labels: map[string]string{"ctf.loadgen": "true"},
					Cmd: []string{"python", "-c", loadgenScript, labIP, strconv.Itoa(n), secs, think, path, body}},
				&container.HostConfig{Resources: container.Resources{Memory: 1 << 30, NanoCPUs: 2e9}},
				&network.NetworkingConfig{EndpointsConfig: map[string]*network.EndpointSettings{netID: {}}}, nil, "")
			if err != nil {
				t.Fatalf("load generator: %v", err)
			}
			defer cli.ContainerRemove(context.Background(), gen.ID, container.RemoveOptions{Force: true})

			var peakMem uint64
			var peakPIDs uint64
			var cpuSamples []float64
			done := make(chan struct{})
			sampled := make(chan struct{})
			var thr0, thrLast container.ThrottlingData
			thrSeen := false
			go func() {
				defer close(sampled)
				var prevCPU uint64
				var prevT time.Time
				for {
					select {
					case <-done:
						return
					case <-time.After(time.Second):
					}
					r, err := cli.ContainerStatsOneShot(ctx, cid)
					if err != nil {
						continue
					}
					var st container.StatsResponse
					_ = json.NewDecoder(r.Body).Decode(&st)
					r.Body.Close()
					peakMem = max(peakMem, st.MemoryStats.Usage)
					peakPIDs = max(peakPIDs, st.PidsStats.Current)
					// CFS quota: periods in which the container hit its CPU limit and was paused.
					thr := st.CPUStats.ThrottlingData
					if !thrSeen {
						thr0, thrSeen = thr, true
					}
					thrLast = thr
					now := time.Now()
					if !prevT.IsZero() && st.CPUStats.CPUUsage.TotalUsage >= prevCPU {
						cpuSamples = append(cpuSamples, float64(st.CPUStats.CPUUsage.TotalUsage-prevCPU)/float64(now.Sub(prevT).Nanoseconds())*100)
					}
					prevCPU, prevT = st.CPUStats.CPUUsage.TotalUsage, now
				}
			}()
			if err := cli.ContainerStart(ctx, gen.ID, container.StartOptions{}); err != nil {
				t.Fatalf("load generator start: %v", err)
			}
			waitC, waitErr := cli.ContainerWait(ctx, gen.ID, container.WaitConditionNotRunning)
			select {
			case <-waitC:
			case err := <-waitErr:
				t.Fatalf("load generator wait: %v", err)
			}
			close(done)
			<-sampled
			var res loadgenResult
			for _, l := range e.dk.GetLogs(ctx, gen.ID, 20) {
				if i := strings.Index(l, "LOADGEN "); i >= 0 {
					_ = json.Unmarshal([]byte(l[i+len("LOADGEN "):]), &res)
				}
			}
			if res.OK+res.Errors == 0 {
				t.Fatalf("no result from the load generator: %v", e.dk.GetLogs(ctx, gen.ID, 20))
			}
			// Detach the generator from the lab network before the teardown removes the network.
			if err := cli.ContainerRemove(ctx, gen.ID, container.RemoveOptions{Force: true}); err != nil {
				t.Errorf("remove load generator: %v", err)
			}
			sort.Float64s(cpuSamples)
			cpuPeak := 0.0
			if len(cpuSamples) > 0 {
				cpuPeak = cpuSamples[len(cpuSamples)-1]
			}

			// 3. The lab survived: still running, not OOM-killed, still answers.
			after, err := cli.ContainerInspect(ctx, cid)
			if err != nil {
				t.Fatal(err)
			}
			alive := after.State.Running && !after.State.OOMKilled
			answers := false
			if out, err := docker.Exec(ctx, cli, cid, []string{"python", "-c",
				"import urllib.request;print(urllib.request.urlopen('http://127.0.0.1" + path + "',timeout=5).status)"}, ""); err == nil {
				answers = strings.Contains(out, "200")
			}

			// 4. Everybody leaves; the container is parked, then reaped.
			td := time.Now()
			for _, inst := range insts {
				if err := e.s.Destroy(ctx, inst, models.LabStopped); err != nil {
					t.Errorf("destroy: %v", err)
				}
			}
			e.s.ReapEmptyShared(ctx) // grace 0 in this config
			teardown := time.Since(td)
			left := e.count(t)

			kinds, _ := json.Marshal(res.ErrorKinds)
			fmt.Printf("LOAD-SHARED lab=%s N=%d think_ms=%s secs=%s joined=%d containers=%d join_p50=%s join_p95=%s join_max=%s join_wall=%s "+
				"requests_ok=%d errors=%d error_pct=%.2f error_kinds=%s rps=%.1f lat_p50=%.1fms lat_p95=%.1fms lat_p99=%.1fms lat_max=%.1fms "+
				"peak_mem=%dMiB mem_limit=%s peak_pids=%d pids_limit=256 peak_cpu=%.0f%% cpu_limit=%.2f cpu_throttled=%d/%d_periods alive=%t answers_after=%t oom=%t teardown=%s leftovers=%d/%d\n",
				slug, n, think, secs, n-failed, len(containers), durs[n/2].Round(time.Millisecond), durs[int(0.95*float64(n-1))].Round(time.Millisecond),
				durs[n-1].Round(time.Millisecond), joinWall.Round(time.Millisecond),
				res.OK, res.Errors, res.ErrorPct, kinds, res.RPS, res.P50, res.P95, res.P99, res.Max,
				peakMem>>20, tpl.MemoryLimit, peakPIDs, cpuPeak, tpl.CPULimit,
				thrLast.ThrottledPeriods-thr0.ThrottledPeriods, thrLast.Periods-thr0.Periods, alive, answers, after.State.OOMKilled,
				teardown.Round(time.Millisecond), left.containers-e.start.containers, left.networks-e.start.networks)
			if !alive || !answers {
				t.Errorf("the shared lab did not survive N=%d players (running=%t oom=%t answers=%t)", n, after.State.Running, after.State.OOMKilled, answers)
			}
			if left != e.start {
				t.Errorf("leftovers after teardown: %v -> %v", e.start, left)
			}
		})
	}
}
