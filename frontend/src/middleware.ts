import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import LogtoClient from '@logto/next/edge';
import { getLogtoConfig } from '@/lib/logto';

// `/mapa` stays public/no-auth for now — it's being built standalone while
// there's no backend running to actually authenticate against. Wire it back
// behind auth once it's ready to be the real logged-in app screen.
const publicPaths = ['/mapa', '/eventos', '/recompensas'];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (publicPaths.some((p) => pathname.startsWith(p)) || pathname === '/') {
    return NextResponse.next();
  }

  // The session is Logto's encrypted HttpOnly cookie; the SDK decrypts and
  // validates it here, so a forged or tampered cookie does not pass.
  const { isAuthenticated } = await new LogtoClient(getLogtoConfig()).getLogtoContext(request);
  if (!isAuthenticated) {
    const signIn = new URL('/api/auth/sign-in', request.url);
    signIn.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(signIn);
  }

  return NextResponse.next();
}

export const config = {
  // Anything under public/ (images, fonts, etc.) is a static asset, not a
  // route — it must never hit the auth redirect. `/api` has its own auth
  // (Logto routes + the authenticated backend proxy).
  matcher: ['/((?!api|socket.io|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)'],
};
