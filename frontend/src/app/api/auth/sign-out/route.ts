import { NextRequest, NextResponse } from 'next/server';
import { REFRESH_COOKIE } from '@/lib/session-cookies';
import { backendAuth, clearSessionCookies } from '@/lib/server-session';

export const dynamic = 'force-dynamic';

async function signOut(request: NextRequest): Promise<void> {
  const rt = request.cookies.get(REFRESH_COOKIE)?.value;
  // Revoke the refresh token at the identity provider so a copied cookie stops working too.
  if (rt) await backendAuth('logout', { refresh_token: rt }).catch(() => null);
}

export async function POST(request: NextRequest) {
  await signOut(request);
  const res = new NextResponse(null, { status: 204 });
  clearSessionCookies(res);
  return res;
}

// GET so a plain link works (it lands on the login screen).
export async function GET(request: NextRequest) {
  await signOut(request);
  const res = NextResponse.redirect(new URL('/login', request.nextUrl.origin));
  clearSessionCookies(res);
  return res;
}
