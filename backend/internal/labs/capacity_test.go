package labs

import "testing"

var gib = int64(1024 * 1024 * 1024)

// The production box: 32 GB, 16 cores, 80 % ceiling, 6 GB / 2 cores kept for the platform.
var prodLimits = Limits{Pct: 80, ReserveRAM: 6 * gib, ReserveCPU: 2, Overcommit: 2.5}

func TestBudgetsForProductionHost(t *testing.T) {
	ram, cpu := Budgets(32*gib, 16, prodLimits)
	wantRAM := int64(float64(32*gib)*0.8) - 6*gib
	if ram != wantRAM {
		t.Fatalf("ram budget = %d, want %d", ram, wantRAM)
	}
	if cpu < 10.79 || cpu > 10.81 { // 0.8×16 − 2
		t.Fatalf("cpu budget = %v, want 10.8", cpu)
	}
}

func TestAdmitMemoryIsAHardCeiling(t *testing.T) {
	ramB, cpuB := Budgets(32*gib, 16, prodLimits)
	mb256 := int64(256 * 1024 * 1024)
	// Fill memory to within one lab of the budget.
	committed := ramB - mb256
	if !Admit(committed, 0, mb256, 0.5, ramB, cpuB, prodLimits.Overcommit) {
		t.Fatal("a lab that exactly fits must be admitted")
	}
	if Admit(committed+1, 0, mb256, 0.5, ramB, cpuB, prodLimits.Overcommit) {
		t.Fatal("one byte over the RAM budget must be refused")
	}
}

func TestAdmitCPUMayBeOvercommitted(t *testing.T) {
	ramB, cpuB := Budgets(32*gib, 16, prodLimits)
	limit := cpuB * prodLimits.Overcommit // 27 cores worth of limits
	if !Admit(0, limit-0.5, 1, 0.5, ramB, cpuB, prodLimits.Overcommit) {
		t.Fatal("CPU limits up to budget×overcommit must be admitted")
	}
	if Admit(0, limit-0.4, 1, 0.5, ramB, cpuB, prodLimits.Overcommit) {
		t.Fatal("CPU limits beyond budget×overcommit must be refused")
	}
}

func TestPushSampleKeepsWindow(t *testing.T) {
	var s []float64
	for i := 0; i < 20; i++ {
		s = pushSample(s, float64(i))
	}
	if len(s) != usageSamples {
		t.Fatalf("window = %d, want %d", len(s), usageSamples)
	}
	if got, _ := avg(s); got != 16.5 { // mean of 14..19
		t.Fatalf("avg = %v, want 16.5", got)
	}
}

func TestHostUsageOver(t *testing.T) {
	u := &hostUsage{cpu: []float64{90, 95, 85}, mem: []float64{40, 41}}
	if !u.over(80) {
		t.Fatal("avg cpu 90 must trip an 80 limit")
	}
	if u.over(95) {
		t.Fatal("avg cpu 90 / mem 40 must not trip a 95 limit")
	}
	if (&hostUsage{}).over(1) {
		t.Fatal("no samples must never block")
	}
}

func TestBudgetsOnASmallHostStillLeaveRoomForLabs(t *testing.T) {
	// A laptop / Docker Desktop VM: 7.7 GB, 16 cores. The fixed 6 GB reserve would leave ~0;
	// the reserve is capped at 25 % of the host so labs can still run.
	small := int64(7733 * 1024 * 1024)
	ram, _ := Budgets(small, 16, prodLimits)
	want := int64(float64(small)*0.8) - small/4
	if ram != want || ram < 3*gib {
		t.Fatalf("ram budget = %d, want %d (≥ 3 GiB)", ram, want)
	}
}

func TestBudgetsNeverNegative(t *testing.T) {
	ram, cpu := Budgets(1*gib, 1, Limits{Pct: 5, ReserveRAM: 6 * gib, ReserveCPU: 2})
	if ram < 0 || cpu < 0 {
		t.Fatalf("budgets must not be negative, got %d / %v", ram, cpu)
	}
}
