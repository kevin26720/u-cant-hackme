import { NextRequest, NextResponse } from 'next/server';
import { backendAuth, setSessionCookies, type BackendSession } from '@/lib/server-session';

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

  const res = NextResponse.json({ user: (data as BackendSession).user }, { headers: { 'Cache-Control': 'no-store' } });
  setSessionCookies(res, request, data as BackendSession);
  return res;
}
