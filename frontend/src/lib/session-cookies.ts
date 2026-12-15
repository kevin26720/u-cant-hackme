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

// Quick access (Google / GitHub) and the mandatory nickname. All HttpOnly: the browser's JavaScript never sees them.
/** The OAuth `state` of the sign-in in progress; the callback only accepts the browser that started it. */
export const OAUTH_STATE_COOKIE = 'ctf_oauth_state';
/** Where to go once the quick access finishes (already sanitised). */
export const OAUTH_NEXT_COOKIE = 'ctf_oauth_next';
/** Signed ticket that lets this browser pick the nickname of an account that has none (10 minutes). */
export const NICKNAME_TICKET_COOKIE = 'ctf_nick_ticket';
export const NICKNAME_TICKET_MAX_AGE_SECONDS = 10 * 60;
/** Set while the quick access in progress is a LINK from Settings (not a sign-in). */
export const OAUTH_LINK_COOKIE = 'ctf_oauth_link';
export const OAUTH_PROVIDERS = ['google', 'github'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

/** True when a request carries a session (or at least a refresh token that can open one). */
export function hasSession(get: (name: string) => { value: string } | undefined): boolean {
  return !!get(ACCESS_COOKIE)?.value || !!get(REFRESH_COOKIE)?.value;
}
