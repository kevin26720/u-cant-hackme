package labs

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

func TestEffectiveProfile(t *testing.T) {
	ctx := "priv-escalation"
	suid := models.LabTemplate{DockerContext: &ctx, SecurityProfile: "standard", NoNewPrivileges: false,
		ExtraCaps: db.StringList{"SETUID", "SETGID"}, TmpfsPaths: db.StringList{"/app/uploads"}}

	got := effectiveProfile(suid)
	if got.profile != docker.ProfileStandard || !slices.Equal(got.caps, []string{"SETUID", "SETGID"}) || !got.allowEscalation {
		t.Errorf("dedicated lab must keep its declared exceptions, got %+v", got)
	}

	suid.Shared = true
	got = effectiveProfile(suid)
	if got.profile != docker.ProfileStrict || len(got.caps) != 0 || got.allowEscalation {
		t.Errorf("a shared lab is always strict and ignores exceptions, got %+v", got)
	}
	if !slices.Equal(got.tmpfs, []string{"/app/uploads"}) {
		t.Errorf("declared tmpfs still applies to shared labs (writes stay in memory), got %v", got.tmpfs)
	}

	if p := effectiveProfile(models.LabTemplate{NoNewPrivileges: true}); p.profile != docker.ProfileStandard || p.allowEscalation {
		t.Errorf("empty profile defaults to standard with no-new-privileges, got %+v", p)
	}
}

func TestStartLabAppliesTemplateExceptions(t *testing.T) {
	e := newLabEnv(t)
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET extra_caps = 'SETGID,SETUID', no_new_privileges = false, tmpfs_paths = '/app/uploads' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	o := e.dk.created[0]
	if !slices.Equal(o.ExtraCaps, []string{"SETGID", "SETUID"}) || !o.AllowPrivilegeEscalation || !slices.Equal(o.EphemeralVolumes, []string{"/app/uploads"}) {
		t.Errorf("exceptions not passed to Docker: %+v", o)
	}
}

func TestStartLabRefusesForbiddenCapability(t *testing.T) {
	e := newLabEnv(t)
	// Written straight to the database: every API path rejects it, StartLab must too.
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET extra_caps = 'SYS_ADMIN' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	_, err := e.s.StartLab(context.Background(), e.user, e.tpl, models.RoleAdmin)
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("want 400, got %v", err)
	}
	if len(e.dk.ensured) != 0 || len(e.dk.networks) != 0 || len(e.dk.created) != 0 {
		t.Error("nothing may be built or created for a template with a forbidden capability")
	}
}

func TestUpdateTemplateHardening(t *testing.T) {
	e := newLabEnv(t)
	ctx := context.Background()
	strict, caps := "strict", []string{"cap_chown"}

	// Repo lab (has a docker_context, not uploaded): owned by its Dockerfile labels.
	_, err := e.s.UpdateTemplate(ctx, e.tpl, TemplatePatch{SecurityProfile: &strict})
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("hardening of a scanner-managed lab must not be editable, got %v", err)
	}

	// Uploaded lab: an admin may change it, within the allowlist.
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET generated_by = 'review', docker_context = 'reviewed-x-1' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	got, err := e.s.UpdateTemplate(ctx, e.tpl, TemplatePatch{SecurityProfile: &strict, ExtraCaps: &caps})
	if err != nil {
		t.Fatal(err)
	}
	if got.SecurityProfile != "strict" || !slices.Equal([]string(got.ExtraCaps), []string{"CHOWN"}) {
		t.Errorf("got profile=%q caps=%v", got.SecurityProfile, got.ExtraCaps)
	}
	bad := []string{"NET_RAW"}
	if _, err := e.s.UpdateTemplate(ctx, e.tpl, TemplatePatch{ExtraCaps: &bad}); !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("NET_RAW must be rejected, got %v", err)
	}
	other := "privileged"
	if _, err := e.s.UpdateTemplate(ctx, e.tpl, TemplatePatch{SecurityProfile: &other}); err == nil {
		t.Fatal("unknown profile must be rejected")
	}
	// Unrelated fields of a repo lab stay editable (shared is an admin decision).
	shared := true
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET generated_by = 'manual', docker_context = 'demo-lab' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	if got, err := e.s.UpdateTemplate(ctx, e.tpl, TemplatePatch{Shared: &shared}); err != nil || !got.Shared {
		t.Fatalf("shared must stay editable: %v %+v", err, got)
	}
}
