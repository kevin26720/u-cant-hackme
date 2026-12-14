import { NextRequest, NextResponse } from 'next/server';
import { backendAuth, publicUrl } from '@/lib/server-session';
import { OAUTH_NEXT_COOKIE, OAUTH_PROVIDERS, OAUTH_STATE_COOKIE, type OAuthProvider } from '@/lib/session-cookies';
import { sanitizeRedirect } from '@/lib/utils';

export const dynamic = 'force-dynamic';

function isSecure(request: NextRequest): boolean {
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  return proto.split(',')[0].trim() === 'https';
}

// Starts the quick access: the backend stores a one-time state and answers with the provider's
// authorization URL; the browser is sent there. The state is also kept in an HttpOnly cookie, so the
// callback only accepts the browser that started the sign-in.
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const fail = (code: string) => NextResponse.redirect(publicUrl(request, `/login?error=${code}`));
  if (!OAUTH_PROVIDERS.includes(provider as OAuthProvider)) return fail('social_unavailable');

  const upstream = await backendAuth('social/start', { provider }).catch(() => null);
  if (!upstream) return fail('social_unavailable');
  if (upstream.status === 429) return fail('social_rate');
  const data = (await upstream.json().catch(() => ({}))) as { authorize_url?: string; state?: string };
  if (!upstream.ok || !data.authorize_url || !data.state) return fail('social_unavailable');

  const res = NextResponse.redirect(data.authorize_url);
  const base = { httpOnly: true, sameSite: 'lax' as const, secure: isSecure(request), path: '/api/auth', maxAge: 10 * 60 };
  res.cookies.set(OAUTH_STATE_COOKIE, data.state, base);
  res.cookies.set(OAUTH_NEXT_COOKIE, sanitizeRedirect(request.nextUrl.searchParams.get('redirect')), base);
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
