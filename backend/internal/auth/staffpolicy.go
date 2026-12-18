package auth

import (
	"strings"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// Phase 13D: policy of the moderador accounts, kept in one place.
//
//   - Their identifier lives in the reserved domain @uchm.com. Nobody can register (by e-mail or through a
//     provider) with an address of that domain, so a moderador identity can only be created by the admins
//     (database + Logto), never simulated through the open registration.
//   - A moderador neither changes the password from Settings nor links/enters with Google or GitHub: those
//     operations belong to an admin (Logto console or scripts/logto-reset-password.sh).

// StaffEmailDomain is the reserved domain of the moderador identifiers.
const StaffEmailDomain = "@uchm.com"

// IsStaffEmail tells whether an address belongs to the reserved moderador domain (case-insensitive).
func IsStaffEmail(email string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(email)), StaffEmailDomain)
}

// errReservedEmail is what public registration answers for an @uchm.com address.
func errReservedEmail() error {
	return httpx.BadRequest("Ese dominio de correo está reservado y no se puede usar para registrarse")
}

// errModeradorRestricted is what a moderador gets for password changes and provider links.
func errModeradorRestricted(what string) error {
	return httpx.Forbidden("Las cuentas de moderador no pueden " + what + ": lo gestiona un administrador.")
}

func isModerador(role string) bool { return role == models.RoleModerador }
