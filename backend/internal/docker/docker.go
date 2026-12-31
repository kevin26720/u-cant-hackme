// Package docker wraps the Docker Engine API for lab containers and networks.
package docker

import (
	"archive/tar"
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"github.com/docker/docker/api/types/build"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/image"
	"github.com/docker/docker/api/types/network"
	"github.com/docker/docker/client"
	"github.com/docker/docker/pkg/stdcopy"
	"github.com/docker/go-connections/nat"
)

type Service struct {
	cli *client.Client

	mu            sync.Mutex
	subnetCounter int

	// buildSlots bounds concurrent image builds (they use CPU/RAM outside any lab's limits).
	buildSlots chan struct{}
	// tagLocks serialises builds of one image tag so concurrent starts build it once.
	tagMu    sync.Mutex
	tagLocks map[string]*sync.Mutex
}

// NewClient builds a Docker client honouring DOCKER_HOST (tcp://host:port) and
// falling back to the local unix socket.
func NewClient(dockerHost string) (*client.Client, error) {
	opts := []client.Opt{client.WithAPIVersionNegotiation()}
	if strings.HasPrefix(dockerHost, "tcp://") {
		opts = append(opts, client.WithHost(dockerHost))
	} else {
		opts = append(opts, client.WithHost("unix:///var/run/docker.sock"))
	}
	return client.NewClientWithOpts(opts...)
}

func New(dockerHost string) (*Service, error) {
	cli, err := NewClient(dockerHost)
	if err != nil {
		return nil, err
	}
	return &Service{cli: cli, buildSlots: make(chan struct{}, 2), tagLocks: map[string]*sync.Mutex{}}, nil
}

// Client exposes the raw client to the terminal gateway and VPN service.
func (s *Service) Client() *client.Client { return s.cli }

type CreateContainerOptions struct {
	Image            string
	Name             string
	NetworkID        string
	CPULimit         float64
	MemoryLimit      string
	ExposeToHost     bool
	Ports            string
	// EphemeralVolumes are extra tmpfs mounts (writable, noexec, nosuid, 64 MiB), e.g. an
	// upload directory of a lab that otherwise runs with a read-only root fs.
	EphemeralVolumes []string
	// Labels are set on the container (ctf.shared, ctf.template) so a restart can reconcile them.
	Labels map[string]string
	// Profile is ProfileStandard (default when empty) or ProfileStrict; see profile.go.
	Profile string
	// ExtraCaps are added after dropping ALL (on top of NET_BIND_SERVICE); each must be in AllowedCaps.
	ExtraCaps []string
	// AllowPrivilegeEscalation removes no-new-privileges (only for SUID-escalation labs).
	AllowPrivilegeEscalation bool
	// Env is passed to the container ("KEY=value"), e.g. CTF_FLAG for per-instance flags.
	Env []string
	// FlagTmpfs mounts a small tmpfs at FlagDir where the lab's entrypoint (ctf-init.sh) writes
	// the per-instance flag. It works under both profiles (also with a read-only root fs).
	FlagTmpfs bool
}

// FlagDir is where per-instance flags live inside a lab container. The lab's flag path
// (/flag.txt, /root/flag.txt, ...) is a symlink to FlagDir/flag, created at image build time.
const FlagDir = "/run/ctf"

type CreatedContainer struct {
	ContainerID string
	IPAddress   string
	HostPort    int
}

// LabSubnetPrefix is the /16 every lab network is carved from (as /24s). It must
// match the route the OpenVPN nodes push to clients and the FORWARD rule in
// openvpn-cluster/entrypoint.sh (172.20.0.0/16), or VPN users cannot reach labs.
const LabSubnetPrefix = "172.20"

// LabSubnet returns the /24 and gateway for lab network number n (1..254).
func LabSubnet(n int) (subnet, gateway string) {
	return fmt.Sprintf("%s.%d.0/24", LabSubnetPrefix, n), fmt.Sprintf("%s.%d.1", LabSubnetPrefix, n)
}

// CreateNetwork allocates the next free 172.20.N.0/24 bridge network.
func (s *Service) CreateNetwork(ctx context.Context, name string) (string, error) {
	slog.Info("creating network", "name", name)
	var lastErr error
	for attempt := 0; attempt < 254; attempt++ {
		s.mu.Lock()
		octet := s.subnetCounter%254 + 1 // 1..254
		s.subnetCounter++
		s.mu.Unlock()

		subnet, gateway := LabSubnet(octet)
		// Internal: no route to the internet or the host. The only way in is
		// through the VPN nodes attached to it, gated by their LAB_ACL chain.
		resp, err := s.cli.NetworkCreate(ctx, name, network.CreateOptions{
			Driver:   "bridge",
			Internal: true,
			IPAM: &network.IPAM{
				Driver: "default",
				Config: []network.IPAMConfig{{Subnet: subnet, Gateway: gateway}},
			},
		})
		if err == nil {
			slog.Info("lab network ready", "name", name, "subnet", subnet)
			return resp.ID, nil
		}
		lastErr = err
		if !strings.Contains(err.Error(), "Pool overlaps") {
			return "", err
		}
		slog.Debug("subnet in use; trying next", "subnet", subnet)
	}
	if lastErr == nil {
		lastErr = errors.New("could not allocate a lab network subnet")
	}
	return "", fmt.Errorf("no free subnet in %s.0.0/16 for lab networks: %w", LabSubnetPrefix, lastErr)
}

// buildSpec turns the options into the Docker container and host configuration. It is pure (no
// daemon calls) so the hardening applied to lab containers can be unit-tested. primary is the
// first declared port, the one whose host binding CreateContainer reports. It is the single
// place every lab container goes through, so the capability allowlist is enforced here.
func buildSpec(o CreateContainerOptions) (cfg *container.Config, hostCfg *container.HostConfig, primary string, err error) {
	if err := ValidateProfile(o.Profile); err != nil {
		return nil, nil, "", err
	}
	if err := ValidateCaps(o.ExtraCaps); err != nil {
		return nil, nil, "", err
	}
	for _, p := range o.EphemeralVolumes {
		if err := ValidateTmpfsPath(p); err != nil {
			return nil, nil, "", err
		}
	}
	ports := o.Ports
	if ports == "" {
		ports = "80"
	}
	var containerPorts []string
	for _, p := range strings.Split(ports, ",") {
		if p = strings.TrimSpace(p); p != "" {
			containerPorts = append(containerPorts, p)
		}
	}
	if len(containerPorts) == 0 {
		containerPorts = []string{"80"}
	}
	primary = containerPorts[0]

	exposed := nat.PortSet{}
	bindings := nat.PortMap{}
	if o.ExposeToHost {
		for _, p := range containerPorts {
			port := nat.Port(p + "/tcp")
			exposed[port] = struct{}{}
			bindings[port] = []nat.PortBinding{{HostIP: "0.0.0.0", HostPort: "0"}}
		}
	}

	tmpfs := map[string]string{}
	for _, vol := range o.EphemeralVolumes {
		tmpfs[vol] = "rw,noexec,nosuid,size=64m"
	}

	strict := o.Profile == ProfileStrict
	pids := int64(512)
	if strict {
		pids = 256
	}
	mem := parseMemory(o.MemoryLimit)
	hostCfg = &container.HostConfig{
		NetworkMode: container.NetworkMode(o.NetworkID),
		Resources: container.Resources{
			NanoCPUs: int64(o.CPULimit * 1e9),
			Memory:   mem,
			// Equal to Memory: no swap on top of the limit (Docker's default allows as much again).
			MemorySwap: mem,
			PidsLimit:  &pids,
		},
		Privileged: false,
		// Every capability is dropped; NET_BIND_SERVICE keeps services on :80 working when they
		// run as root. Templates may add allowlisted capabilities (validated above).
		CapDrop:        []string{"ALL"},
		CapAdd:         NormalizeCaps(append([]string{"NET_BIND_SERVICE"}, o.ExtraCaps...)),
		ReadonlyRootfs: strict,
	}
	if !o.AllowPrivilegeEscalation {
		hostCfg.SecurityOpt = []string{"no-new-privileges:true"}
	}
	if strict {
		// One container may serve many users: nobody may persist changes in it. Writes go to tmpfs.
		if tmpfs["/tmp"] == "" {
			tmpfs["/tmp"] = "rw,noexec,nosuid,size=64m"
		}
		tmpfs["/run"] = "rw,noexec,nosuid,size=16m"
		tmpfs["/var/tmp"] = "rw,noexec,nosuid,size=16m"
	}
	if o.FlagTmpfs {
		// mode=1777: the entrypoint runs as the image's USER (root, node, ctfplayer...) and must be able
		// to create the flag file; it then sets the file's own mode (444, or 600 for root-only flags).
		tmpfs[FlagDir] = "rw,noexec,nosuid,nodev,size=1m,mode=1777"
	}
	if o.ExposeToHost {
		hostCfg.PortBindings = bindings
	}
	if len(tmpfs) > 0 {
		hostCfg.Tmpfs = tmpfs
	}
	cfg = &container.Config{Image: o.Image, Labels: o.Labels, Env: o.Env}
	if o.ExposeToHost {
		cfg.ExposedPorts = exposed
	}
	return cfg, hostCfg, primary, nil
}

func (s *Service) CreateContainer(ctx context.Context, o CreateContainerOptions) (*CreatedContainer, error) {
	slog.Info("creating container", "name", o.Name, "image", o.Image, "profile", o.Profile, "extra_caps", o.ExtraCaps)
	cfg, hostCfg, primary, err := buildSpec(o)
	if err != nil {
		return nil, err
	}

	created, err := s.cli.ContainerCreate(ctx, cfg, hostCfg, nil, nil, o.Name)
	if err != nil {
		return nil, err
	}
	if err := s.cli.ContainerStart(ctx, created.ID, container.StartOptions{}); err != nil {
		return nil, err
	}
	info, err := s.cli.ContainerInspect(ctx, created.ID)
	if err != nil {
		return nil, err
	}

	res := &CreatedContainer{ContainerID: created.ID}
	if o.ExposeToHost && info.NetworkSettings != nil {
		if b := info.NetworkSettings.Ports[nat.Port(primary+"/tcp")]; len(b) > 0 {
			res.HostPort, _ = strconv.Atoi(b[0].HostPort)
		}
	}
	if info.NetworkSettings != nil {
		for _, n := range info.NetworkSettings.Networks {
			if n.IPAddress != "" {
				res.IPAddress = n.IPAddress
				break
			}
		}
	}
	return res, nil
}

func (s *Service) RemoveContainer(ctx context.Context, id string) {
	slog.Info("removing container", "id", id)
	timeout := 5
	_ = s.cli.ContainerStop(ctx, id, container.StopOptions{Timeout: &timeout})
	if err := s.cli.ContainerRemove(ctx, id, container.RemoveOptions{Force: true}); err != nil {
		slog.Error("failed to remove container", "id", id, "err", err)
	}
}

func (s *Service) RemoveNetwork(ctx context.Context, id string) {
	slog.Info("removing network", "id", id)
	if err := s.cli.NetworkRemove(ctx, id); err != nil {
		slog.Error("failed to remove network", "id", id, "err", err)
	}
}

const (
	maxLogTail  = 1000
	maxLogBytes = 4 << 20 // 4 MiB
)

// ClampLogTail keeps a user-chosen tail inside 1..maxLogTail.
func ClampLogTail(n int) int {
	if n < 1 {
		return 200
	}
	if n > maxLogTail {
		return maxLogTail
	}
	return n
}

// GetLogs returns the last `tail` lines of stdout+stderr.
func (s *Service) GetLogs(ctx context.Context, id string, tail int) []string {
	tail = ClampLogTail(tail)
	rc, err := s.cli.ContainerLogs(ctx, id, container.LogsOptions{
		ShowStdout: true, ShowStderr: true, Tail: strconv.Itoa(tail), Timestamps: true,
	})
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "configured logging driver does not support reading") {
			return []string{"[logs-unavailable] Docker logging driver for this container does not support reading via docker logs."}
		}
		slog.Error("failed to fetch logs", "id", id, "err", err)
		return []string{}
	}
	defer rc.Close()
	// Bounded read: a chatty container must not be able to fill backend memory.
	raw, _ := io.ReadAll(io.LimitReader(rc, maxLogBytes))
	return demuxLogs(raw)
}

// demuxLogs decodes Docker's multiplexed stream framing (8-byte headers).
func demuxLogs(raw []byte) []string {
	lines := []string{}
	for off := 0; off+8 <= len(raw); {
		size := int(binary.BigEndian.Uint32(raw[off+4 : off+8]))
		end := off + 8 + size
		if end > len(raw) {
			end = len(raw)
		}
		for _, l := range strings.Split(string(raw[off+8:end]), "\n") {
			if strings.TrimSpace(l) != "" {
				lines = append(lines, l)
			}
		}
		off += 8 + size
	}
	return lines
}

func (s *Service) PullImage(ctx context.Context, ref string) error {
	slog.Info("pulling image", "image", ref)
	rc, err := s.cli.ImagePull(ctx, ref, image.PullOptions{})
	if err != nil {
		return err
	}
	defer rc.Close()
	_, err = io.Copy(io.Discard, rc)
	return err
}

func (s *Service) ImageExists(ctx context.Context, ref string) bool {
	_, err := s.cli.ImageInspect(ctx, ref)
	return err == nil
}

// BuildImage tars the directory at contextPath and builds it as imageName.
func (s *Service) BuildImage(ctx context.Context, contextPath, imageName string) error {
	slog.Info("building image", "image", imageName, "context", contextPath)
	buf, err := tarDir(contextPath)
	if err != nil {
		return err
	}
	resp, err := s.cli.ImageBuild(ctx, buf, build.ImageBuildOptions{
		Tags: []string{imageName}, Remove: true, Dockerfile: "Dockerfile",
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	var buildErr string
	sc := bufio.NewScanner(resp.Body)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	for sc.Scan() {
		var ev struct {
			Stream      string `json:"stream"`
			Error       string `json:"error"`
			ErrorDetail struct {
				Message string `json:"message"`
			} `json:"errorDetail"`
		}
		if json.Unmarshal(sc.Bytes(), &ev) != nil {
			continue
		}
		if ev.ErrorDetail.Message != "" {
			buildErr = ev.ErrorDetail.Message
		} else if ev.Error != "" {
			buildErr = ev.Error
		}
		if l := strings.TrimSpace(ev.Stream); l != "" {
			slog.Debug(l)
		}
	}
	if buildErr != "" {
		return errors.New(buildErr)
	}
	return sc.Err()
}

func tarDir(root string) (io.Reader, error) {
	var buf bytes.Buffer
	tw := tar.NewWriter(&buf)
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil || rel == "." {
			return err
		}
		if IsGuideFile(rel) {
			return nil // never inside the image (see IsGuideFile)
		}
		hdr, err := tar.FileInfoHeader(info, "")
		if err != nil {
			return err
		}
		hdr.Name = filepath.ToSlash(rel)
		if err := tw.WriteHeader(hdr); err != nil {
			return err
		}
		if info.Mode().IsRegular() {
			f, err := os.Open(path)
			if err != nil {
				return err
			}
			defer f.Close()
			_, err = io.Copy(tw, f)
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if err := tw.Close(); err != nil {
		return nil, err
	}
	return &buf, nil
}

var memRe = regexp.MustCompile(`(?i)^(\d+)([kmg]?)$`)

func parseMemory(limit string) int64 {
	m := memRe.FindStringSubmatch(limit)
	if m == nil {
		return 256 * 1024 * 1024
	}
	v, _ := strconv.ParseInt(m[1], 10, 64)
	if v <= 0 {
		// Docker reads Memory=0 as "no limit"; never let a 0 reach the daemon.
		return 256 * 1024 * 1024
	}
	switch strings.ToLower(m[2]) {
	case "k":
		return v * 1024
	case "m":
		return v * 1024 * 1024
	case "g":
		return v * 1024 * 1024 * 1024
	}
	return v
}

// IsRunning reports whether a container is currently running.
func (s *Service) IsRunning(ctx context.Context, id string) bool {
	info, err := s.cli.ContainerInspect(ctx, id)
	return err == nil && info.State != nil && info.State.Running
}

// Exec runs cmd inside a container (as its default user), feeding stdin when
// non-empty, and returns stdout. A non-zero exit code is an error carrying
// stderr. It returns when ctx ends even if the command never does.
func Exec(ctx context.Context, cli *client.Client, containerID string, cmd []string, stdin string) (string, error) {
	ex, err := cli.ContainerExecCreate(ctx, containerID, container.ExecOptions{
		AttachStdin: stdin != "", AttachStdout: true, AttachStderr: true, Cmd: cmd,
	})
	if err != nil {
		return "", err
	}
	hij, err := cli.ContainerExecAttach(ctx, ex.ID, container.ExecAttachOptions{})
	if err != nil {
		return "", err
	}
	defer hij.Close()
	// The hijacked connection ignores ctx: without this, a hung command blocks the reads below forever.
	defer context.AfterFunc(ctx, hij.Close)()
	if stdin != "" {
		if _, err := io.WriteString(hij.Conn, stdin); err != nil {
			return "", errors.Join(ctx.Err(), err)
		}
		_ = hij.CloseWrite()
	}
	var stdout, stderr bytes.Buffer
	if _, err := stdcopy.StdCopy(&stdout, &stderr, hij.Reader); err != nil {
		return "", errors.Join(ctx.Err(), err)
	}
	info, err := cli.ContainerExecInspect(ctx, ex.ID)
	if err != nil {
		return "", err
	}
	if info.ExitCode != 0 {
		return stdout.String(), fmt.Errorf("exec %s exited %d: %s", strings.Join(cmd, " "), info.ExitCode, strings.TrimSpace(stderr.String()))
	}
	return stdout.String(), nil
}

// SetMaxBuilds bounds how many image builds may run at once (default 2).
func (s *Service) SetMaxBuilds(n int) {
	if n < 1 {
		n = 1
	}
	s.buildSlots = make(chan struct{}, n)
}

// ParseMemory converts a Docker-style limit ("256m", "1g") to bytes.
func ParseMemory(limit string) int64 { return parseMemory(limit) }

// IsGuideFile reports whether rel (a path relative to a lab's root) is the lab's hints or writeup
// (HINTS.json, SOLUTION.md at the root). They never enter the build context (Phase 8G): a Dockerfile
// with "COPY . ." would otherwise put the solution inside the image the player attacks, where a path
// traversal or an RCE could read it. They are not part of the image cache key either, so editing a
// hint rebuilds nothing.
func IsGuideFile(rel string) bool {
	rel = filepath.ToSlash(rel)
	return strings.EqualFold(rel, "SOLUTION.md") || strings.EqualFold(rel, "HINTS.json")
}

// ContextTag returns a short content hash of every file that goes into the build context (all files
// under contextPath but the guide files, see IsGuideFile). Two builds with the same hash are
// byte-identical inputs, so the image can be reused.
func ContextTag(contextPath string) (string, error) { return hashTree(contextPath, true) }

// TreeHash is ContextTag over every file, guide files included: the lab store uses it to tell
// whether a local copy matches the published one (a hint edit must still be synced).
func TreeHash(contextPath string) (string, error) { return hashTree(contextPath, false) }

func hashTree(contextPath string, skipGuides bool) (string, error) {
	h := sha256.New()
	err := filepath.Walk(contextPath, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(contextPath, path)
		if err != nil || rel == "." {
			return err
		}
		if skipGuides && IsGuideFile(rel) {
			return nil
		}
		fmt.Fprintf(h, "%s\x00%d\x00", filepath.ToSlash(rel), info.Mode())
		if info.Mode().IsRegular() {
			f, err := os.Open(path)
			if err != nil {
				return err
			}
			defer f.Close()
			if _, err := io.Copy(h, f); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil))[:12], nil
}

func (s *Service) tagLock(tag string) *sync.Mutex {
	s.tagMu.Lock()
	defer s.tagMu.Unlock()
	l, ok := s.tagLocks[tag]
	if !ok {
		l = &sync.Mutex{}
		s.tagLocks[tag] = l
	}
	return l
}

// EnsureImage returns "<repo>:<content hash>", building it only when no image
// with that exact content exists yet. Images are immutable and every container
// starts from a fresh writable layer, so reusing one never leaks state between
// users. built reports whether a build actually ran.
func (s *Service) EnsureImage(ctx context.Context, contextPath, repo string) (ref string, built bool, err error) {
	tag, err := ContextTag(contextPath)
	if err != nil {
		return "", false, err
	}
	ref = repo + ":" + tag
	l := s.tagLock(ref)
	l.Lock()
	defer l.Unlock()
	if s.ImageExists(ctx, ref) {
		return ref, false, nil
	}
	select {
	case s.buildSlots <- struct{}{}:
		defer func() { <-s.buildSlots }()
	case <-ctx.Done():
		return "", false, ctx.Err()
	}
	if err := s.BuildImage(ctx, contextPath, ref); err != nil {
		return "", false, err
	}
	return ref, true, nil
}

// ListByLabel returns the IDs of every container (running or not) carrying key=value.
func (s *Service) ListByLabel(ctx context.Context, key, value string) ([]string, error) {
	list, err := s.cli.ContainerList(ctx, container.ListOptions{All: true, Filters: filters.NewArgs(filters.Arg("label", key+"="+value))})
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(list))
	for _, c := range list {
		ids = append(ids, c.ID)
	}
	return ids, nil
}

// ContainerNetworks returns the IDs of the networks a container is attached to.
func (s *Service) ContainerNetworks(ctx context.Context, id string) []string {
	info, err := s.cli.ContainerInspect(ctx, id)
	if err != nil || info.NetworkSettings == nil {
		return nil
	}
	var out []string
	for _, n := range info.NetworkSettings.Networks {
		out = append(out, n.NetworkID)
	}
	return out
}
