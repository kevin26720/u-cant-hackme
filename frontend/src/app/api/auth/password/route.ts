import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL, resolveAccessToken, setSessionCookies, type BackendSession } from '@/lib/server-session';

export const dynamic = 'force-dynamic';

// Changes the password of the signed-in user. The backend closes every session (this one too) and answers
// with a fresh one opened with the new password: the cookies are replaced here, so the person stays signed in
// on this browser and signed out everywhere else.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ message: 'Solicitud inválida' }, { status: 400 });
  }
  const { token } = await resolveAccessToken(request);
  if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const upstream = await fetch(`${BACKEND_URL}/api/auth/me/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    cache: 'no-store',
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ message: 'No se pudo contactar con el servidor' }, { status: 502 });
  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return NextResponse.json(data, { status: upstream.status });

  const res = NextResponse.json({ user: (data as BackendSession).user }, { headers: { 'Cache-Control': 'no-store' } });
  setSessionCookies(res, request, data as BackendSession);
  return res;
}
