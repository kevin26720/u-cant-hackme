// Nickname rules — mirrored by the backend (auth.RegisterRequest), which is the
// real gatekeeper; these only give instant feedback and keep junk out of the
// request. ASCII only on purpose: look-alike letters from other alphabets
// would let someone pose as another player.
export const NICKNAME_MIN = 3;
export const NICKNAME_MAX = 20;

const ALLOWED = /^[A-Za-z0-9_-]+$/;

/** Cleans what the user types: drops anything that isn't a letter, digit, "_" or "-" (spaces, symbols,
 *  tildes, emoji, control characters) and caps the length. Safe to run on every keystroke. */
export function sanitizeNickname(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, NICKNAME_MAX);
}

// Mirrors the backend list: names that would let someone pose as the staff.
const RESERVED = new Set([
  'admin', 'administrator', 'administrador', 'root', 'system', 'sistema',
  'soporte', 'support', 'moderador', 'moderator', 'staff', 'ucanthackme',
]);

/** Returns a user-facing error, or null when the nickname is valid. */
export function validateNickname(nickname: string): string | null {
  if (!nickname) return 'El nickname es obligatorio';
  if (nickname.length < NICKNAME_MIN) return `El nickname debe tener al menos ${NICKNAME_MIN} caracteres`;
  if (nickname.length > NICKNAME_MAX) return `El nickname no puede superar los ${NICKNAME_MAX} caracteres`;
  if (!ALLOWED.test(nickname)) return 'Solo se admiten letras (sin tildes), números, guion y guion bajo';
  if (RESERVED.has(nickname.toLowerCase())) return 'Ese nickname está reservado';
  return null;
}

/** First letter of the nickname, uppercased, for the header avatar. */
export function nicknameInitial(nickname: string | null | undefined, fallback = 'U'): string {
  const first = nickname?.trim().charAt(0);
  return first ? first.toUpperCase() : fallback;
}
