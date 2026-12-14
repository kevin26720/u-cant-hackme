package labs

import (
	"bufio"
	"context"
	"log/slog"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/httpx"
)

// ErrCapacityFull is returned (HTTP 503) when starting another lab would push the host past its budget.
const ErrCapacityFull = "El servidor está al límite de capacidad. Intenta de nuevo en unos minutos."

// Limits are the knobs of the capacity formula (all configurable, see config.Config).
type Limits struct {
	Pct        float64 // max share of the host that platform + labs may use, e.g. 80
	ReserveRAM int64   // bytes kept for the platform's own services
	ReserveCPU float64 // cores kept for the platform's own services
	Overcommit float64 // factor by which the sum of CPU limits may exceed the CPU budget
}

// Budgets turns the host size into what the labs may commit:
//
//	RAM budget = Pct% × RAM_total − platform reserve
//	CPU budget = Pct% × cores     − platform reserve
//
// The platform reserve is what Postgres, Logto, the backend... need, but on a
// small machine (a laptop, a CI runner) a fixed reserve sized for the real server
// would leave nothing for labs, so it never exceeds 25 % of the host.
//
// Memory limits are real ceilings, so they are never oversold. CPU limits are
// only a cap on bursts and labs sit idle most of the time, so the sum of CPU
// limits may exceed the CPU budget by Overcommit.
func Budgets(totalRAM int64, cpus int, l Limits) (ramBudget int64, cpuBudget float64) {
	reserveRAM := min(l.ReserveRAM, totalRAM/4)
	reserveCPU := min(l.ReserveCPU, float64(cpus)/4)
	ramBudget = int64(float64(totalRAM)*l.Pct/100) - reserveRAM
	cpuBudget = float64(cpus)*l.Pct/100 - reserveCPU
	if ramBudget < 0 {
		ramBudget = 0
	}
	if cpuBudget < 0 {
		cpuBudget = 0
	}
	return ramBudget, cpuBudget
}

// Admit reports whether a new container (newRAM bytes, newCPU cores) fits next to what is
// already committed. It is pure so the formula can be tested without Docker.
func Admit(committedRAM int64, committedCPU float64, newRAM int64, newCPU float64, ramBudget int64, cpuBudget, overcommit float64) bool {
	if committedRAM+newRAM > ramBudget {
		return false
	}
	return committedCPU+newCPU <= cpuBudget*overcommit
}

// hostUsage keeps a short moving average of real CPU and memory use of the host,
// read from /proc (the backend container sees the host's /proc/stat and
// /proc/meminfo). It is the second guard: the commitments above are worst-case,
// this one reacts to what the host is actually doing (builds, bursts...).
type hostUsage struct {
	mu      sync.Mutex
	cpu     []float64 // last samples, 0..100
	mem     []float64
	prevTot uint64
	prevIdl uint64
}

const usageSamples = 6 // 6 × 5 s = 30 s window

func (u *hostUsage) sample() {
	tot, idl, ok := readCPUStat()
	memPct, memOK := readMemUsedPct()
	u.mu.Lock()
	defer u.mu.Unlock()
	if ok {
		if u.prevTot != 0 && tot > u.prevTot {
			busy := 100 * (1 - float64(idl-u.prevIdl)/float64(tot-u.prevTot))
			u.cpu = pushSample(u.cpu, busy)
		}
		u.prevTot, u.prevIdl = tot, idl
	}
	if memOK {
		u.mem = pushSample(u.mem, memPct)
	}
}

func pushSample(s []float64, v float64) []float64 {
	s = append(s, v)
	if len(s) > usageSamples {
		s = s[len(s)-usageSamples:]
	}
	return s
}

func avg(s []float64) (float64, bool) {
	if len(s) == 0 {
		return 0, false
	}
	var sum float64
	for _, v := range s {
		sum += v
	}
	return sum / float64(len(s)), true
}

// over reports whether the 30 s average of CPU or memory is at or above pct.
// Without samples (non-Linux, tests) it never blocks.
func (u *hostUsage) over(pct float64) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	if c, ok := avg(u.cpu); ok && c >= pct {
		return true
	}
	if m, ok := avg(u.mem); ok && m >= pct {
		return true
	}
	return false
}

func readCPUStat() (total, idle uint64, ok bool) {
	f, err := os.Open("/proc/stat")
	if err != nil {
		return 0, 0, false
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	if !sc.Scan() {
		return 0, 0, false
	}
	fields := strings.Fields(sc.Text()) // cpu user nice system idle iowait irq softirq steal ...
	if len(fields) < 5 || fields[0] != "cpu" {
		return 0, 0, false
	}
	for i, v := range fields[1:] {
		n, err := strconv.ParseUint(v, 10, 64)
		if err != nil {
			return 0, 0, false
		}
		total += n
		if i == 3 || i == 4 { // idle + iowait
			idle += n
		}
	}
	return total, idle, true
}

func readMemUsedPct() (float64, bool) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, false
	}
	defer f.Close()
	var total, avail float64
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		v, _ := strconv.ParseFloat(fields[1], 64)
		switch fields[0] {
		case "MemTotal:":
			total = v
		case "MemAvailable:":
			avail = v
		}
	}
	if total == 0 {
		return 0, false
	}
	return 100 * (1 - avail/total), true
}

// RunCapacitySampler feeds hostUsage every 5 seconds.
func (s *Service) RunCapacitySampler(ctx context.Context) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.usage.sample()
		}
	}
}

// committed sums the limits of every distinct lab container that is running
// (shared containers count once, however many users are on them).
func (s *Service) committed(ctx context.Context) (ram int64, cpu float64, err error) {
	var rows []struct {
		Memory string  `db:"memory_limit"`
		CPU    float64 `db:"cpu_limit"`
	}
	if err = s.db.SelectContext(ctx, &rows, `SELECT DISTINCT ON (i.container_id) t.memory_limit, t.cpu_limit
		FROM lab_instances i JOIN lab_templates t ON t.id = i.template_id
		WHERE i.status = 'running' AND i.container_id IS NOT NULL`); err != nil {
		return 0, 0, err
	}
	for _, r := range rows {
		ram += docker.ParseMemory(r.Memory)
		cpu += r.CPU
	}
	// Shared containers waiting out their grace period still hold their resources.
	s.mu.Lock()
	for _, e := range s.emptyShared {
		ram += e.ramBytes
		cpu += e.cpu
	}
	s.mu.Unlock()
	return ram, cpu, nil
}

// admit decides whether a brand-new container for tpl may be created.
func (s *Service) admit(ctx context.Context, memLimit string, cpuLimit float64) error {
	if s.limits.Pct <= 0 {
		return nil // capacity control disabled (tests)
	}
	totalRAM, cpus, ok := hostResources()
	if !ok {
		slog.Warn("capacity: cannot read host resources; skipping the commitment check")
		return nil
	}
	ramBudget, cpuBudget := Budgets(totalRAM, cpus, s.limits)
	ram, cpu, err := s.committed(ctx)
	if err != nil {
		return err
	}
	if !Admit(ram, cpu, docker.ParseMemory(memLimit), cpuLimit, ramBudget, cpuBudget, s.limits.Overcommit) || s.usage.over(s.limits.Pct) {
		return httpx.ServiceUnavailable(ErrCapacityFull)
	}
	return nil
}

// hostResources returns the host's total memory and CPU count. They come from /proc rather than the
// Docker API: the docker-socket-proxy does not allow /info, and the backend container sees the host's
// /proc/meminfo (on Docker Desktop, the VM's).
func hostResources() (totalRAM int64, cpus int, ok bool) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0, false
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) >= 2 && fields[0] == "MemTotal:" {
			kb, err := strconv.ParseInt(fields[1], 10, 64)
			if err != nil {
				return 0, 0, false
			}
			return kb * 1024, runtime.NumCPU(), true
		}
	}
	return 0, 0, false
}
