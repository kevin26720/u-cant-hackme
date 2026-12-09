package auth

import (
	"context"
	"strings"
	"testing"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/testutil"
)

// Hardening: if ADMIN_EMAIL was already registered publicly (row with a Logto
// identity, role user), the bootstrap must not promote it to admin.
func TestBootstrapDoesNotPromoteRegisteredAccount(t *testing.T) {
	conn := testutil.DB(t)
	email := "boot-" + strings.ReplaceAll(t.Name(), "/", "_") + "@test.io"
	var id string
	if err := conn.Get(&id, `INSERT INTO users (email, role, logto_id) VALUES ($1,'user','logto-attacker') RETURNING id`, email); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Exec(`DELETE FROM users WHERE id = $1`, id) })

	cfg := &config.Config{AdminEmail: email, AdminPassword: "x"}
	if err := BootstrapAdmin(context.Background(), conn, cfg, nil); err != nil {
		t.Fatal(err)
	}
	var role string
	if err := conn.Get(&role, `SELECT role FROM users WHERE id = $1`, id); err != nil || role != "user" {
		t.Fatalf("pre-registered account was promoted: role=%q err=%v", role, err)
	}
}
