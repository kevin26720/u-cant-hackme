import { NextRequest, NextResponse } from 'next/server';
import { resolveAccessToken, setSessionCookies } from '@/lib/server-session';

export const dynamic = 'force-dynamic';

// Short-lived API access token for the socket.io handshake only — the browser
// can't read the HttpOnly cookies, and WebSocket auth is sent in the handshake
// payload. Never returns the refresh token.
export async function GET(request: NextRequest) {
  const { token, renewed } = await resolveAccessToken(request);
  if (!token) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const res = NextResponse.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
  if (renewed) setSessionCookies(res, request, renewed);
  return res;
}
