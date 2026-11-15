package docker

import (
	"slices"
	"strings"
	"testing"

	"github.com/docker/go-connections/nat"
)

func mustSpec(t *testing.T, o CreateContainerOptions) (*specView, string) {
	t.Helper()
	cfg, hc, primary, err := buildSpec(o)
	if err != nil {
		t.Fatalf("buildSpec: %v", err)
	}
	return &specView{cfg.Image, cfg.Labels, cfg.ExposedPorts, string(hc.NetworkMode), hc.Privileged, hc.NanoCPUs, hc.Memory, hc.MemorySwap,
		*hc.PidsLimit, hc.CapDrop, hc.CapAdd, hc.SecurityOpt, hc.ReadonlyRootfs, hc.Tmpfs, hc.PortBindings, len(hc.Binds) + len(hc.Mounts)}, primary
}

type specView struct {
	image      string
	labels     map[string]string
	exposed    nat.PortSet
	network    string
	privileged bool
	cpu, mem   int64
	swap, pids int64
	capDrop    []string
	capAdd     []string
	secOpt     []string
	readOnly   bool
	tmpfs      map[string]string
	bindings   nat.PortMap
	hostMounts int
}

// Guarantees every lab container has, whatever its profile.
func assertBaseline(t *testing.T, s *specView) {
	t.Helper()
	if s.privileged {
		t.Error("lab containers must never be privileged")
	}
	if !slices.Equal(s.capDrop, []string{"ALL"}) {
		t.Errorf("CapDrop = %v, want [ALL]", s.capDrop)
	}
	if !slices.Contains(s.capAdd, "NET_BIND_SERVICE") {
		t.Errorf("CapAdd = %v must keep NET_BIND_SERVICE", s.capAdd)
	}
	if s.swap != s.mem || s.mem == 0 {
		t.Errorf("MemorySwap=%d Memory=%d: swap must equal memory (no swap beyond the limit)", s.swap, s.mem)
	}
	if s.hostMounts != 0 {
		t.Error("lab containers must not mount anything from the host")
	}
}

func TestBuildSpecStandardProfile(t *testing.T) {
	s, primary := mustSpec(t, CreateContainerOptions{
		Image: "ctf-lab-x:abc", NetworkID: "net1", CPULimit: 0.5, MemoryLimit: "128m",
		Labels: map[string]string{"ctf.lab": "true"},
	})
	assertBaseline(t, s)
	if s.image != "ctf-lab-x:abc" || s.labels["ctf.lab"] != "true" || s.network != "net1" {
		t.Errorf("config = %+v", s)
	}
	if primary != "80" {
		t.Errorf("primary port = %q, want 80 when none declared", primary)
	}
	if s.cpu != 500_000_000 || s.mem != 128<<20 {
		t.Errorf("cpu=%d mem=%d", s.cpu, s.mem)
	}
	if s.pids != 512 {
		t.Errorf("pids = %d, want 512", s.pids)
	}
	if !slices.Equal(s.capAdd, []string{"NET_BIND_SERVICE"}) {
		t.Errorf("standard adds only NET_BIND_SERVICE, got %v", s.capAdd)
	}
	if !slices.Equal(s.secOpt, []string{"no-new-privileges:true"}) {
		t.Errorf("security opts = %v", s.secOpt)
	}
	if s.readOnly || len(s.tmpfs) != 0 {
		t.Errorf("standard keeps a writable root fs without tmpfs: ro=%v tmpfs=%v", s.readOnly, s.tmpfs)
	}
	if len(s.bindings) != 0 || len(s.exposed) != 0 {
		t.Error("no host ports unless ExposeToHost")
	}
}

func TestBuildSpecStrictProfile(t *testing.T) {
	s, _ := mustSpec(t, CreateContainerOptions{Image: "i", NetworkID: "n", Profile: ProfileStrict, MemoryLimit: "256m"})
	assertBaseline(t, s)
	if !slices.Contains(s.secOpt, "no-new-privileges:true") {
		t.Errorf("security opts = %v", s.secOpt)
	}
	if !s.readOnly {
		t.Error("strict has a read-only root fs")
	}
	for _, p := range []string{"/tmp", "/run", "/var/tmp"} {
		if s.tmpfs[p] == "" {
			t.Errorf("missing tmpfs %s", p)
		}
	}
	if s.pids != 256 {
		t.Errorf("pids = %d, want 256", s.pids)
	}
}

func TestBuildSpecExceptions(t *testing.T) {
	s, _ := mustSpec(t, CreateContainerOptions{
		Image: "i", Profile: ProfileStandard,
		ExtraCaps:                []string{"setuid", "CAP_SETGID", "SETUID", " sys_chroot "},
		AllowPrivilegeEscalation: true,
		EphemeralVolumes:         []string{"/app/uploads"},
	})
	assertBaseline(t, s)
	if want := []string{"NET_BIND_SERVICE", "SETGID", "SETUID", "SYS_CHROOT"}; !slices.Equal(s.capAdd, want) {
		t.Errorf("CapAdd = %v, want %v (normalised, de-duplicated)", s.capAdd, want)
	}
	if len(s.secOpt) != 0 {
		t.Errorf("AllowPrivilegeEscalation must drop no-new-privileges, got %v", s.secOpt)
	}
	if s.tmpfs["/app/uploads"] == "" || s.readOnly {
		t.Errorf("extra tmpfs on a writable root fs: tmpfs=%v ro=%v", s.tmpfs, s.readOnly)
	}
}

func TestBuildSpecStrictKeepsDeclaredTmpfs(t *testing.T) {
	s, _ := mustSpec(t, CreateContainerOptions{Image: "i", Profile: ProfileStrict, EphemeralVolumes: []string{"/app/data"}})
	if !s.readOnly || s.tmpfs["/app/data"] == "" || s.tmpfs["/tmp"] == "" {
		t.Errorf("strict + extra tmpfs: ro=%v tmpfs=%v", s.readOnly, s.tmpfs)
	}
}

func TestBuildSpecRejectsDangerousCapabilities(t *testing.T) {
	for _, c := range []string{"SYS_ADMIN", "NET_ADMIN", "NET_RAW", "SYS_PTRACE", "SYS_MODULE", "cap_sys_admin", "ALL"} {
		if _, _, _, err := buildSpec(CreateContainerOptions{Image: "i", ExtraCaps: []string{c}}); err == nil {
			t.Errorf("capability %q must be rejected", c)
		}
	}
}

func TestBuildSpecRejectsBadProfileAndTmpfs(t *testing.T) {
	if _, _, _, err := buildSpec(CreateContainerOptions{Image: "i", Profile: "privileged"}); err == nil {
		t.Error("unknown profile must be rejected")
	}
	for _, p := range []string{"/", "/proc", "/sys/fs", "/dev/shm", "/etc", "relative", "/a/../b", "/a,b", "/x:y"} {
		if _, _, _, err := buildSpec(CreateContainerOptions{Image: "i", EphemeralVolumes: []string{p}}); err == nil {
			t.Errorf("tmpfs path %q must be rejected", p)
		}
	}
}

func TestBuildSpecPorts(t *testing.T) {
	cfg, hc, primary, err := buildSpec(CreateContainerOptions{Image: "i", Ports: " 22, 80 ", ExposeToHost: true})
	if err != nil {
		t.Fatal(err)
	}
	if primary != "22" {
		t.Errorf("primary = %q, want the first declared port", primary)
	}
	for _, p := range []nat.Port{"22/tcp", "80/tcp"} {
		if _, ok := cfg.ExposedPorts[p]; !ok {
			t.Errorf("port %s not exposed", p)
		}
		if b := hc.PortBindings[p]; len(b) != 1 || b[0].HostPort != "0" {
			t.Errorf("port %s binding = %v", p, b)
		}
	}
}

func TestBuildSpecFlagTmpfsAndEnv(t *testing.T) {
	for _, profile := range []string{ProfileStandard, ProfileStrict} {
		cfg, hc, _, err := buildSpec(CreateContainerOptions{Image: "i", Profile: profile, FlagTmpfs: true, Env: []string{"CTF_FLAG=CTF{x_1}"}})
		if err != nil {
			t.Fatal(err)
		}
		opts := hc.Tmpfs[FlagDir]
		for _, want := range []string{"mode=1777", "noexec", "nosuid", "size=1m"} {
			if !strings.Contains(opts, want) {
				t.Errorf("%s: flag tmpfs options %q missing %s", profile, opts, want)
			}
		}
		if !slices.Equal(cfg.Env, []string{"CTF_FLAG=CTF{x_1}"}) {
			t.Errorf("env = %v", cfg.Env)
		}
	}
	if _, hc, _, _ := buildSpec(CreateContainerOptions{Image: "i"}); hc.Tmpfs[FlagDir] != "" {
		t.Error("no flag tmpfs for static labs")
	}
}
