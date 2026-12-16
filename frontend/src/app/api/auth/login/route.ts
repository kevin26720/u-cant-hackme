import { NextRequest, NextResponse } from 'next/server';
import { backendAuth, setSessionCookies, type BackendSession } from '@/lib/server-session';
import { NICKNAME_TICKET_COOKIE, NICKNAME_TICKET_MAX_AGE_SECONDS } from '@/lib/session-cookies';

export const dynamic = 'force-dynamic';

// Signs the user in through the backend (no redirects) and keeps the tokens in
// HttpOnly cookies. The browser only gets the profile back.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ message: 'Solicitud inválida' }, { status: 400 });
  }
  const upstream = await backendAuth('login', body).catch(() => null);
  if (!upstream) return NextResponse.json({ message: 'No se pudo contactar con el servidor' }, { status: 502 });
  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return NextResponse.json(data, { status: upstream.status });

  // An account without a nickname (created before they existed) does not get a session: it gets a ticket
  // to pick one first. The ticket stays in an HttpOnly cookie.
  const pending = data as { status?: string; ticket?: string };
  if (pending.status === 'needs_nickname' && pending.ticket) {
    const res = NextResponse.json({ status: 'needs_nickname' }, { headers: { 'Cache-Control': 'no-store' } });
    const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
    res.cookies.set(NICKNAME_TICKET_COOKIE, pending.ticket, {
      httpOnly: true, sameSite: 'lax', secure: proto.split(',')[0].trim() === 'https', path: '/', maxAge: NICKNAME_TICKET_MAX_AGE_SECONDS,
    });
    return res;
  }

  const res = NextResponse.json({ user: (data as BackendSession).user }, { headers: { 'Cache-Control': 'no-store' } });
  setSessionCookies(res, request, data as BackendSession);
  return res;
}
