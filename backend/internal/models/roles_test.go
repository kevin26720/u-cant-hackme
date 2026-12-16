package models

import "testing"

func TestIsStaff(t *testing.T) {
	for role, want := range map[string]bool{RoleUser: false, RoleModerador: true, RoleAdmin: true, "": false, "root": false} {
		if got := IsStaff(role); got != want {
			t.Errorf("IsStaff(%q) = %v, want %v", role, got, want)
		}
	}
}
