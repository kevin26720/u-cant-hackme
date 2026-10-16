import { NextRequest, NextResponse } from 'next/server';
import { getAccessToken, getLogtoContext } from '@logto/next/server-actions';
import { API_RESOURCE, getLogtoConfig } from '@/lib/logto';

export const dynamic = 'force-dynamic';

const BACKEND_URL = (process.env.BACKEND_INTERNAL_URL || 'http://backend:4000').replace(/\/$/, '');

// Request headers that must not be forwarded: the session cookie never leaves
// the frontend, and any client-supplied Authorization is replaced below.
const STRIP_REQUEST = new Set(['host', 'cookie', 'authorization', 'connection', 'content-length']);
const STRIP_RESPONSE = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection']);

/**
 * Authenticated proxy to the Go backend. The browser holds only the HttpOnly
 * Logto session cookie; this handler swaps it for a short-lived access token
 * and forwards the call. Routes under /api/auth/* (sign-in, callback, ...)
 * have their own handlers and take precedence over this catch-all.
 */
async function proxy(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const config = getLogtoConfig();

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!STRIP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });

  const { isAuthenticated } = await getLogtoContext(config);
  if (isAuthenticated) {
    try {
      headers.set('Authorization', `Bearer ${await getAccessToken(config, API_RESOURCE || undefined)}`);
    } catch {
      return NextResponse.json({ message: 'Session expired' }, { status: 401 });
    }
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstream = await fetch(`${BACKEND_URL}/api/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    // Required by undici when streaming a request body.
    ...(hasBody ? { duplex: 'half' } : {}),
    redirect: 'manual',
  } as RequestInit);

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!STRIP_RESPONSE.has(key.toLowerCase())) responseHeaders.set(key, value);
  });
  return new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
