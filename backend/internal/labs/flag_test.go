package labs

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// envFlag returns the CTF_FLAG passed to a container.
func envFlag(o docker.CreateContainerOptions) string {
	for _, e := range o.Env {
		if v, ok := strings.CutPrefix(e, "CTF_FLAG="); ok {
			return v
		}
	}
	return ""
}

func (e *labEnv) dynamic(t *testing.T) {
	t.Helper()
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET flag_mode = 'dynamic', flag_base = 'CTF{lab_base}' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
}

func TestDynamicLabGetsItsOwnFlagPerStart(t *testing.T) {
	e := newLabEnv(t)
	e.dynamic(t)
	ctx := context.Background()

	first, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	o := e.dk.created[0]
	f1 := envFlag(o)
	if !strings.HasPrefix(f1, "CTF{lab_base_") || !o.FlagTmpfs {
		t.Fatalf("container must get CTF_FLAG=<base+suffix> and the flag tmpfs: env=%v tmpfs=%v", o.Env, o.FlagTmpfs)
	}
	if first.FlagHash == nil || *first.FlagHash != flags.Hash(f1) {
		t.Fatalf("lease must store the hash of the container's flag, got %v", first.FlagHash)
	}
	if err := e.s.Stop(ctx, e.user, first.ID); err != nil {
		t.Fatal(err)
	}
	second, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	f2 := envFlag(e.dk.created[1])
	if f2 == f1 || *second.FlagHash == *first.FlagHash || *second.FlagHash != flags.Hash(f2) {
		t.Fatal("every start must get a different flag")
	}
}

func TestStaticLabGetsNoFlagEnv(t *testing.T) {
	e := newLabEnv(t)
	inst, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if o := e.dk.created[0]; len(o.Env) != 0 || o.FlagTmpfs || inst.FlagHash != nil {
		t.Fatalf("static lab: env=%v tmpfs=%v hash=%v", o.Env, o.FlagTmpfs, inst.FlagHash)
	}
}

func TestDynamicLabWithoutBaseCreatesNothing(t *testing.T) {
	e := newLabEnv(t)
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET flag_mode = 'dynamic', flag_base = NULL WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	_, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("want 400, got %v", err)
	}
	if len(e.dk.ensured)+len(e.dk.networks)+len(e.dk.created) != 0 {
		t.Error("nothing may be built or created")
	}
}

func TestSharedDynamicLabSharesOneFlagPerContainer(t *testing.T) {
	e := newLabEnv(t)
	e.dynamic(t)
	e.share(t)
	ctx := context.Background()
	b := e.connectedUser(t)

	la, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	lb, err := e.s.StartLab(ctx, b, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	h := flags.Hash(envFlag(e.dk.created[0]))
	if deref(la.FlagHash) != h || deref(lb.FlagHash) != h {
		t.Fatalf("both leases on the shared container must carry its flag hash: a=%v b=%v", la.FlagHash, lb.FlagHash)
	}

	// Everybody leaves; a user arriving during the grace period joins the parked container
	// and must get the same flag hash.
	for _, l := range []*models.LabInstance{la, lb} {
		if err := e.s.Destroy(ctx, l, models.LabStopped); err != nil {
			t.Fatal(err)
		}
	}
	again, err := e.s.StartLab(ctx, b, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if len(e.dk.created) != 1 || deref(again.FlagHash) != h {
		t.Fatalf("rejoining the parked container must keep its flag: created=%d hash=%v", len(e.dk.created), again.FlagHash)
	}

	// The container dies: the next start recreates it with a new flag.
	delete(e.dk.running, deref(again.ContainerID))
	fresh, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	h2 := flags.Hash(envFlag(e.dk.created[1]))
	if h2 == h || deref(fresh.FlagHash) != h2 {
		t.Fatal("a recreated shared container must get a new flag")
	}
}
