import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL, resolveAccessToken, setSessionCookies } from '@/lib/server-session';

export const dynamic = 'force-dynamic';

// Request headers that must not be forwarded: the session cookies never leave
// the frontend, and any client-supplied Authorization is replaced below.
const STRIP_REQUEST = new Set(['host', 'cookie', 'authorization', 'connection', 'content-length']);
const STRIP_RESPONSE = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection']);

/**
 * Authenticated proxy to the Go backend. The browser holds only the HttpOnly
 * session cookies; this handler turns them into an access token (renewing it
 * from the refresh token when it has expired) and forwards the call. Routes under
 * /api/auth/* (login, register, sign-out, token) have their own handlers and take
 * precedence over this catch-all.
 */
async function proxy(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!STRIP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });

  const { token, renewed } = await resolveAccessToken(request);
  if (token) headers.set('Authorization', `Bearer ${token}`);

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
  const res = new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders });
  if (renewed) setSessionCookies(res, request, renewed);
  return res;
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
