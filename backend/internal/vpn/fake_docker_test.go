package vpn

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/docker/docker/client"
)

// fakeDaemon is a minimal Docker Engine API stand-in: it implements only exec create / start (hijacked)
// / inspect, which is all docker.Exec uses. It records every command per container, with the stdin it
// received, and answers with canned stdout per container.
type fakeDaemon struct {
	mu     sync.Mutex
	calls  []execCall
	stdout map[string]string // container -> stdout to return
	live   map[string]string // container -> stdout of the live read ("sh -c"), when it differs from stdout
	down   map[string]bool   // container -> exec create fails (node down)
	hung   map[string]bool   // container -> commands start and never finish
	execs  map[string]execCall
	// attached: networks each container reports on inspect. connects: "network>container" requests received.
	attached map[string][]string
	connects []string
	n      int
}

type execCall struct {
	Container string
	Cmd       []string
	Stdin     string
}

func newFakeDaemon(t *testing.T) (*fakeDaemon, *client.Client) {
	t.Helper()
	d := &fakeDaemon{stdout: map[string]string{}, live: map[string]string{}, down: map[string]bool{}, hung: map[string]bool{}, execs: map[string]execCall{}}
	srv := httptest.NewServer(http.HandlerFunc(d.serve))
	t.Cleanup(srv.Close)
	cli, err := client.NewClientWithOpts(client.WithHost("tcp://"+strings.TrimPrefix(srv.URL, "http://")), client.WithVersion("1.45"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cli.Close() })
	return d, cli
}

func (d *fakeDaemon) serve(w http.ResponseWriter, r *http.Request) {
	p := strings.TrimPrefix(r.URL.Path, "/v1.45")
	parts := strings.Split(strings.Trim(p, "/"), "/")
	switch {
	case r.Method == "GET" && len(parts) == 3 && parts[0] == "containers" && parts[2] == "json":
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.down[parts[1]] {
			http.Error(w, `{"message":"no such container"}`, http.StatusNotFound)
			return
		}
		nets := map[string]any{}
		for _, id := range d.attached[parts[1]] {
			nets["net-"+id] = map[string]string{"NetworkID": id}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"NetworkSettings": map[string]any{"Networks": nets}})
	case r.Method == "POST" && len(parts) == 3 && parts[0] == "networks" && parts[2] == "connect":
		var body struct{ Container string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		d.mu.Lock()
		defer d.mu.Unlock()
		d.connects = append(d.connects, parts[1]+">"+body.Container)
	case r.Method == "POST" && len(parts) == 3 && parts[0] == "containers" && parts[2] == "exec":
		var body struct{ Cmd []string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.down[parts[1]] {
			http.Error(w, `{"message":"container is not running"}`, http.StatusConflict)
			return
		}
		d.n++
		id := fmt.Sprintf("exec%d", d.n)
		d.execs[id] = execCall{Container: parts[1], Cmd: body.Cmd}
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(map[string]string{"Id": id})
	case r.Method == "POST" && len(parts) == 3 && parts[0] == "exec" && parts[2] == "start":
		_, _ = io.Copy(io.Discard, r.Body) // ExecStartOptions JSON: not stdin
		d.start(w, parts[1])
	case r.Method == "GET" && len(parts) == 3 && parts[0] == "exec" && parts[2] == "json":
		_ = json.NewEncoder(w).Encode(map[string]any{"ExitCode": 0, "Running": false})
	default:
		http.Error(w, "unexpected "+r.Method+" "+r.URL.Path, http.StatusNotFound)
	}
}

func (d *fakeDaemon) start(w http.ResponseWriter, id string) {
	conn, rw, err := w.(http.Hijacker).Hijack()
	if err != nil {
		return
	}
	defer conn.Close()
	rw.WriteString("HTTP/1.1 101 UPGRADED\r\nContent-Type: application/vnd.docker.raw-stream\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n")
	rw.Flush()
	d.mu.Lock()
	call := d.execs[id]
	hung := d.hung[call.Container]
	if hung {
		d.calls = append(d.calls, call)
	}
	d.mu.Unlock()
	if hung {
		_, _ = io.Copy(io.Discard, conn) // until the client gives up
		return
	}
	if len(call.Cmd) > 0 && call.Cmd[0] == "nc" || strings.HasPrefix(strings.Join(call.Cmd, " "), "iptables-restore") {
		// stdin is attached: the client writes it and half-closes
		b, _ := io.ReadAll(bufio.NewReader(rw))
		call.Stdin = string(b)
	}
	d.mu.Lock()
	d.calls = append(d.calls, call)
	out := d.stdout[call.Container]
	if live, ok := d.live[call.Container]; ok && len(call.Cmd) > 0 && call.Cmd[0] == "sh" {
		out = live
	}
	d.mu.Unlock()
	if out != "" {
		hdr := make([]byte, 8)
		hdr[0] = 1
		binary.BigEndian.PutUint32(hdr[4:], uint32(len(out)))
		conn.Write(append(hdr, out...))
	}
	if tc, ok := conn.(*net.TCPConn); ok {
		tc.CloseWrite()
	}
}

func (d *fakeDaemon) callsTo(container string) []execCall {
	d.mu.Lock()
	defer d.mu.Unlock()
	var out []execCall
	for _, c := range d.calls {
		if c.Container == container {
			out = append(out, c)
		}
	}
	return out
}

func svcWithDaemon(t *testing.T, pki string, nodes ...string) (*Service, *fakeDaemon) {
	d, cli := newFakeDaemon(t)
	return &Service{cli: cli, pkiPath: pki, vpnNodes: nodes}, d
}
