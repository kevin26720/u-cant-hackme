import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL, backendAuth, resolveAccessToken, setSessionCookies, type BackendSession } from '@/lib/server-session';
import { NICKNAME_TICKET_COOKIE } from '@/lib/session-cookies';

export const dynamic = 'force-dynamic';

// Saves the mandatory nickname. Two ways in, decided here (never by the browser):
//  - the ticket cookie (quick access of a new account, or a password sign-in of an old account without a
//    nickname): the backend validates it, stores the nickname and only then opens the session;
//  - an already open session (an old account that was signed in when nicknames became mandatory).
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { nickname?: unknown } | null;
  const nickname = typeof body?.nickname === 'string' ? body.nickname : '';
  if (!nickname) return NextResponse.json({ message: 'El nickname es obligatorio' }, { status: 400 });

  const ticket = request.cookies.get(NICKNAME_TICKET_COOKIE)?.value;
  if (ticket) {
    const upstream = await backendAuth('nickname/complete', { ticket, nickname }).catch(() => null);
    if (!upstream) return NextResponse.json({ message: 'No se pudo contactar con el servidor' }, { status: 502 });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const res = NextResponse.json(data, { status: upstream.status });
      // An expired/spent ticket is useless: drop it so the page sends the user back to sign in.
      const spent = upstream.status === 409 && String((data as { message?: unknown }).message).includes('ya tiene');
      if (upstream.status === 401 || spent) {
        res.cookies.set(NICKNAME_TICKET_COOKIE, '', { path: '/', maxAge: 0 });
      }
      return res;
    }
    const res = NextResponse.json({ user: (data as BackendSession).user }, { headers: { 'Cache-Control': 'no-store' } });
    setSessionCookies(res, request, data as BackendSession);
    res.cookies.set(NICKNAME_TICKET_COOKIE, '', { path: '/', maxAge: 0 });
    return res;
  }

  const { token, renewed } = await resolveAccessToken(request);
  if (!token) return NextResponse.json({ message: 'Tu sesión de registro caducó. Vuelve a iniciar sesión.' }, { status: 401 });
  const upstream = await fetch(`${BACKEND_URL}/api/auth/me/nickname`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ nickname }),
    cache: 'no-store',
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ message: 'No se pudo contactar con el servidor' }, { status: 502 });
  const data = await upstream.json().catch(() => ({}));
  const res = NextResponse.json(upstream.ok ? { user: data } : data, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
  if (renewed) setSessionCookies(res, request, renewed);
  return res;
}
