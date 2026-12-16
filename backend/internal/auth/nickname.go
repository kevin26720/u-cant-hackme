package auth

import (
	"strings"

	"ctf-platform/backend/internal/httpx"
)

// reservedNicknames cannot be taken: they would let someone pose as the staff.
var reservedNicknames = map[string]bool{
	"admin": true, "administrator": true, "administrador": true, "root": true, "system": true, "sistema": true,
	"soporte": true, "support": true, "moderador": true, "moderator": true, "staff": true, "ucanthackme": true,
}

// NicknameRequiredMessage is the 403 message that tells the frontend the account must pick a nickname.
const NicknameRequiredMessage = "NICKNAME_REQUIRED"

// checkNickname is the single source of truth for what a nickname may look like
// (the frontend mirrors it only for instant feedback): 3-20 characters, ASCII
// letters, digits, "_" and "-", and not a reserved word. Uniqueness is separate.
func checkNickname(nickname string) error {
	n := []rune(nickname)
	if len(n) < 3 || len(n) > 20 || !nicknamePattern.MatchString(nickname) {
		return httpx.BadRequest("El nickname solo admite letras (sin tildes), números, guion y guion bajo (3 a 20 caracteres)")
	}
	if reservedNicknames[strings.ToLower(nickname)] {
		return httpx.BadRequest("Ese nickname está reservado")
	}
	return nil
}
