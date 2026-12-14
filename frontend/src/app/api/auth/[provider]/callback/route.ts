import { NextRequest, NextResponse } from 'next/server';
import { backendAuth, publicUrl, setSessionCookies, type BackendSession } from '@/lib/server-session';
import {
  NICKNAME_TICKET_COOKIE, NICKNAME_TICKET_MAX_AGE_SECONDS, OAUTH_NEXT_COOKIE, OAUTH_PROVIDERS, OAUTH_STATE_COOKIE,
  type OAuthProvider,
} from '@/lib/session-cookies';
import { sanitizeRedirect } from '@/lib/utils';

export const dynamic = 'force-dynamic';

function isSecure(request: NextRequest): boolean {
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  return proto.split(',')[0].trim() === 'https';
}

// Where the provider sends the browser back. The URL registered at Google / GitHub is
// <FRONTEND_URL>/api/auth/<provider>/callback. The code never reaches the page's JavaScript: this
// handler hands it to the backend, which finishes the sign-in, and answers with a redirect.
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const to = (path: string) => {
    const res = NextResponse.redirect(publicUrl(request, path));
    res.cookies.set(OAUTH_STATE_COOKIE, '', { path: '/api/auth', maxAge: 0 });
    res.cookies.set(OAUTH_NEXT_COOKIE, '', { path: '/api/auth', maxAge: 0 });
    res.headers.set('Cache-Control', 'no-store');
    return res;
  };
  const fail = (code: string) => to(`/login?error=${code}`);

  if (!OAUTH_PROVIDERS.includes(provider as OAuthProvider)) return fail('social_unavailable');
  const q = request.nextUrl.searchParams;
  if (q.get('error')) return fail('social_cancelled'); // the user refused at the provider
  const code = q.get('code');
  const state = q.get('state');
  const cookieState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  // The state must be the one this very browser was given when it left.
  if (!code || !state || !cookieState || cookieState !== state) return fail('social_expired');
  const next = sanitizeRedirect(request.cookies.get(OAUTH_NEXT_COOKIE)?.value);

  const upstream = await backendAuth('social/callback', { provider, code, state }).catch(() => null);
  if (!upstream) return fail('social_unavailable');
  const data = (await upstream.json().catch(() => ({}))) as BackendSession & { status?: string; ticket?: string };
  if (!upstream.ok) {
    if (upstream.status === 409) return fail('social_unverified'); // existing account, e-mail not verified by the provider
    if (upstream.status === 403) return fail('social_suspended');
    if (upstream.status === 429) return fail('social_rate');
    return fail(upstream.status === 400 ? 'social_rejected' : 'social_unavailable');
  }

  if (data.status === 'needs_nickname' && data.ticket) {
    const res = to(`/auth/nickname?redirect=${encodeURIComponent(next)}`);
    res.cookies.set(NICKNAME_TICKET_COOKIE, data.ticket, {
      httpOnly: true, sameSite: 'lax', secure: isSecure(request), path: '/', maxAge: NICKNAME_TICKET_MAX_AGE_SECONDS,
    });
    return res;
  }
  const res = to(next === '/' ? '/mapa' : next);
  setSessionCookies(res, request, data);
  return res;
}
