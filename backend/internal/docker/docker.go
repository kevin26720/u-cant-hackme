// Package docker wraps the Docker Engine API for lab containers and networks.
package docker

import (
	"archive/tar"
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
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
	return &Service{cli: cli}, nil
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
	EphemeralVolumes []string
}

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

func (s *Service) CreateContainer(ctx context.Context, o CreateContainerOptions) (*CreatedContainer, error) {
	slog.Info("creating container", "name", o.Name, "image", o.Image)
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
	primary := containerPorts[0]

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

	isAttacker, _ := regexp.MatchString(`(?i)attacker|kali`, o.Image+o.Name)
	var capAdd []string
	if isAttacker {
		capAdd = []string{"NET_ADMIN", "NET_RAW"}
	}

	hostCfg := &container.HostConfig{
		NetworkMode: container.NetworkMode(o.NetworkID),
		Resources: container.Resources{
			NanoCPUs: int64(o.CPULimit * 1e9),
			Memory:   parseMemory(o.MemoryLimit),
		},
		Privileged:     false,
		ReadonlyRootfs: false,
		CapAdd:         capAdd,
	}
	if o.ExposeToHost {
		hostCfg.PortBindings = bindings
	}
	if len(tmpfs) > 0 {
		hostCfg.Tmpfs = tmpfs
	}
	cfg := &container.Config{Image: o.Image}
	if o.ExposeToHost {
		cfg.ExposedPorts = exposed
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

// GetLogs returns the last `tail` lines of stdout+stderr.
func (s *Service) GetLogs(ctx context.Context, id string, tail int) []string {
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
	raw, _ := io.ReadAll(rc)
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
// stderr.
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
	if stdin != "" {
		if _, err := io.WriteString(hij.Conn, stdin); err != nil {
			return "", err
		}
		_ = hij.CloseWrite()
	}
	var stdout, stderr bytes.Buffer
	if _, err := stdcopy.StdCopy(&stdout, &stderr, hij.Reader); err != nil {
		return "", err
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
