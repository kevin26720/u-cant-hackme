import { NextResponse } from 'next/server';
import { getAccessToken, getLogtoContext } from '@logto/next/server-actions';
import { API_RESOURCE, getLogtoConfig } from '@/lib/logto';

export const dynamic = 'force-dynamic';

// Short-lived API access token for the socket.io handshake only — the browser
// can't read the HttpOnly session cookie, and WebSocket auth is sent in the
// handshake payload. Never returns the refresh token or the session itself.
export async function GET() {
  const config = getLogtoConfig();
  const { isAuthenticated } = await getLogtoContext(config);
  if (!isAuthenticated) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const token = await getAccessToken(config, API_RESOURCE || undefined);
  return NextResponse.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
}
