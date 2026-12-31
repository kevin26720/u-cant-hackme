package vpn

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"ctf-platform/backend/internal/docker"
)

func TestExecReturnsWhenTheCommandHangs(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), "n1")
	d.hung["n1"] = true
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := docker.Exec(ctx, s.cli, "n1", []string{"cat", statusFile}, "")
		done <- err
	}()
	select {
	case err := <-done:
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Errorf("err = %v, want deadline exceeded", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Exec is still blocked after its context ended")
	}
}

func TestAHungNodeDoesNotBlockReadsKillsOrACLOnTheOthers(t *testing.T) {
	defer func(d time.Duration) { execTimeout = d }(execTimeout)
	execTimeout = 200 * time.Millisecond
	s, d := svcWithDaemon(t, t.TempDir(), "n1", "n2")
	d.hung["n1"] = true
	d.stdout["n2"] = statusFor(testUID, "10.8.2.2")
	done := make(chan struct{})
	go func() {
		defer close(done)
		// No deadline of their own, like the revocation and the periodic sync.
		if got := s.SessionDetails(context.Background()); len(got) != 1 || got[0].Node != "n2" {
			t.Errorf("sessions = %+v, want only the one on n2", got)
		}
		s.KillSessions(context.Background(), testUID)
		s.SyncACL(context.Background(), []Grant{{UserID: testUID, TargetIP: "172.20.1.2"}})
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("a hung node blocks the management interface of the whole cluster")
	}
	var kill, acl bool
	for _, c := range d.callsTo("n2") {
		kill = kill || strings.Contains(c.Stdin, "kill "+testUID)
		acl = acl || strings.Contains(c.Stdin, "-s 10.8.2.2/32 -d 172.20.1.2/32 -j ACCEPT")
	}
	if !kill || !acl {
		t.Errorf("on the healthy node: kill=%v acl=%v, want both", kill, acl)
	}
}

func TestSyncACLDoesNotFlushANodeOnARememberedFailure(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), "n1")
	d.stdout["n1"] = statusFor(testUID, "10.8.1.2")
	d.down["n1"] = true
	s.SessionDetails(context.Background()) // fails, and the failure is remembered for sessionsTTL
	d.mu.Lock()
	d.down["n1"] = false
	d.mu.Unlock()
	s.SyncACL(context.Background(), []Grant{{UserID: testUID, TargetIP: "172.20.1.2"}})
	c := d.callsTo("n1")
	if got := c[len(c)-1].Stdin; !strings.Contains(got, "-s 10.8.1.2/32 -d 172.20.1.2/32 -j ACCEPT") {
		t.Errorf("payload = %q, want the user's rule: the node is healthy again", got)
	}
}

func TestACLRulesIgnoresInvalidAddresses(t *testing.T) {
	for _, bad := range []string{"", "0.0.0.0/0", "0.0.0.0/0 -m comment --comment x", "10.8.1.2\n-F", "fd00::1", "lab"} {
		tunnel := ACLRules([]string{"n1"}, map[string][]Session{"u": {{Node: "n1", TunnelIP: bad}}}, []Grant{{UserID: "u", TargetIP: "172.20.1.2"}})
		target := ACLRules([]string{"n1"}, map[string][]Session{"u": {{Node: "n1", TunnelIP: "10.8.1.2"}}}, []Grant{{UserID: "u", TargetIP: bad}})
		if len(tunnel["n1"]) != 0 || len(target["n1"]) != 0 {
			t.Errorf("%q produced rules: tunnel=%q target=%q", bad, tunnel["n1"], target["n1"])
		}
		if _, ok := tunnel["n1"]; !ok {
			t.Errorf("%q: the node lost its entry, so stale rules would not be flushed", bad)
		}
	}
}
