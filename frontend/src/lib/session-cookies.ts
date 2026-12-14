// Names and lifetimes of the session cookies. Edge-safe (no Node APIs): the middleware imports it too.
//
// The session lives in two HttpOnly cookies set by the Next.js server after the
// backend signs the user in: the browser's JavaScript never sees a token. The
// access token is short-lived; the refresh token renews it without asking for the
// password again.
export const ACCESS_COOKIE = 'ctf_at';
export const REFRESH_COOKIE = 'ctf_rt';

/** Refresh-token cookie lifetime. Logto's own refresh token (14 days by default) is the real limit. */
export const REFRESH_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;

/** True when a request carries a session (or at least a refresh token that can open one). */
export function hasSession(get: (name: string) => { value: string } | undefined): boolean {
  return !!get(ACCESS_COOKIE)?.value || !!get(REFRESH_COOKIE)?.value;
}
