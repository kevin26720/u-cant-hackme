import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE, REFRESH_MAX_AGE_SECONDS } from './session-cookies';

/** Where the Go backend listens, as seen from the Next.js server. */
export const BACKEND_URL = (process.env.BACKEND_INTERNAL_URL || 'http://backend:4000').replace(/\/$/, '');

export interface BackendSession {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  user?: { id: string; email: string; role: string };
}

/** Calls the backend's auth endpoints (server to server). */
export async function backendAuth(path: string, body: unknown): Promise<Response> {
  return fetch(`${BACKEND_URL}/api/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

function isSecure(request: NextRequest): boolean {
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  return proto.split(',')[0].trim() === 'https';
}

/** Stores the tokens as HttpOnly cookies on `res`. */
export function setSessionCookies(res: NextResponse, request: NextRequest, s: BackendSession): void {
  const base = { httpOnly: true, sameSite: 'lax' as const, secure: isSecure(request), path: '/' };
  // Expire the access cookie a little early so a token about to lapse is refreshed instead of sent.
  res.cookies.set(ACCESS_COOKIE, s.access_token, { ...base, maxAge: Math.max(s.expires_in - 30, 1) });
  if (s.refresh_token) {
    res.cookies.set(REFRESH_COOKIE, s.refresh_token, { ...base, maxAge: REFRESH_MAX_AGE_SECONDS });
  }
}

export function clearSessionCookies(res: NextResponse): void {
  res.cookies.set(ACCESS_COOKIE, '', { path: '/', maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, '', { path: '/', maxAge: 0 });
}

// Logto rotates the refresh token, so two requests refreshing with the same one at
// once would make the second fail. They share one in-flight refresh instead.
const inflight = new Map<string, Promise<BackendSession | null>>();

async function refresh(refreshToken: string): Promise<BackendSession | null> {
  const existing = inflight.get(refreshToken);
  if (existing) return existing;
  const p = backendAuth('refresh', { refresh_token: refreshToken })
    .then((r) => (r.ok ? (r.json() as Promise<BackendSession>) : null))
    .catch(() => null)
    .finally(() => setTimeout(() => inflight.delete(refreshToken), 10_000));
  inflight.set(refreshToken, p);
  return p;
}

export interface ResolvedToken {
  /** A usable access token, or null when the user has no session. */
  token: string | null;
  /** Set when the token was just renewed: the response must carry the new cookies. */
  renewed?: BackendSession;
}

/** Returns the request's access token, renewing it from the refresh token when it has expired. */
export async function resolveAccessToken(request: NextRequest): Promise<ResolvedToken> {
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  if (access) return { token: access };
  const rt = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!rt) return { token: null };
  const renewed = await refresh(rt);
  return renewed ? { token: renewed.access_token, renewed } : { token: null };
}
