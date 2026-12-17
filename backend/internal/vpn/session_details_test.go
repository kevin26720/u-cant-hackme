package vpn

import (
	"context"
	"strings"
	"testing"
)

const detailStatus = "TITLE\tOpenVPN\n" +
	"HEADER\tCLIENT_LIST\tCommon Name\n" +
	"CLIENT_LIST\tuser-a\t172.30.0.9:5555\t10.8.1.2\t\t1000\t2000\tWed Dec 17 10:00:00 2026\t1797501600\tuser-a\t0\t0\n" +
	"CLIENT_LIST\tuser-b\t172.30.0.9:5556\t10.8.1.3\t\t10\t20\n" +
	"CLIENT_LIST\tUNDEF\t172.30.0.9:5557\t\t\t0\t0\n" +
	"CLIENT_LIST\tuser-c\t172.30.0.9:5558\t\t\t5\t5\n" +
	"CLIENT_LIST\tuser-d\t172.30.0.9:5559\t10.8.1.4\t\tabc\t7\tx\t99\n"

func TestParseSessionDetails(t *testing.T) {
	got := ParseSessionDetails("n1", detailStatus)
	if len(got) != 3 {
		t.Fatalf("want 3 sessions (UNDEF and no-address rows skipped), got %+v", got)
	}
	a := got[0]
	if a.UserID != "user-a" || a.Node != "n1" || a.TunnelIP != "10.8.1.2" || a.BytesReceived != 1000 || a.BytesSent != 2000 || a.ConnectedSince != 1797501600 {
		t.Errorf("user-a: %+v", a)
	}
	if b := got[1]; b.ConnectedSince != 0 || b.BytesSent != 20 {
		t.Errorf("a short row must still parse, with since=0: %+v", b)
	}
	if d := got[2]; d.BytesReceived != 0 || d.BytesSent != 7 || d.ConnectedSince != 99 {
		t.Errorf("a non-numeric counter must read as 0 without dropping the row: %+v", d)
	}
}

func TestParseSessionDetailsEmptyAndGarbage(t *testing.T) {
	for _, in := range []string{"", "nonsense\n", "CLIENT_LIST\n", "CLIENT_LIST\ta\tb\n"} {
		if got := ParseSessionDetails("n", in); len(got) != 0 {
			t.Errorf("%q: %+v", in, got)
		}
	}
}

func TestSessionDetailsCollectsEveryNodeAndSurvivesADownNode(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	d.stdout[threeNodes[0]] = statusFor("11111111-2222-3333-4444-555555555555", "10.8.1.5")
	d.down[threeNodes[1]] = true
	d.stdout[threeNodes[2]] = statusFor("66666666-7777-8888-9999-000000000000", "10.8.3.7")
	got := s.SessionDetails(context.Background())
	if len(got) != 2 {
		t.Fatalf("want one session from node1 and one from node3, got %+v", got)
	}
	nodes := got[0].Node + "," + got[1].Node
	if !strings.Contains(nodes, "node1") || !strings.Contains(nodes, "node3") {
		t.Errorf("nodes: %s", nodes)
	}
	for _, g := range got {
		if g.BytesReceived != 100 || g.BytesSent != 200 {
			t.Errorf("bytes: %+v", g)
		}
	}
}

func TestSessionDetailsIsEmptyNotNilWhenNobodyIsConnected(t *testing.T) {
	s, _ := svcWithDaemon(t, t.TempDir(), threeNodes...)
	if got := s.SessionDetails(context.Background()); got == nil || len(got) != 0 {
		t.Fatalf("want an empty non-nil slice (JSON [] not null), got %#v", got)
	}
}
