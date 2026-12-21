import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { hasSession } from '@/lib/session-cookies';

// `/mapa` stays public/no-auth for now — it's being built standalone while
// there's no backend running to actually authenticate against. Wire it back
// behind auth once it's ready to be the real logged-in app screen.
const publicPaths = ['/mapa', '/eventos', '/ranking', '/foro', '/recompensas', '/documentation'];
// The platform's own sign-in / sign-up screens.
const authPaths = ['/login', '/register', '/forgot-password'];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const signedIn = hasSession((name) => request.cookies.get(name));

  // The nickname step is reached with a ticket cookie (no session yet) or with a session (legacy account).
  if (pathname === '/auth/nickname') return NextResponse.next();

  if (authPaths.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    // Someone who already has a session has nothing to do on the sign-in screens.
    return signedIn ? NextResponse.redirect(new URL('/mapa', request.url)) : NextResponse.next();
  }

  if (publicPaths.some((p) => pathname.startsWith(p)) || pathname === '/') {
    return NextResponse.next();
  }

  // This only decides whether to show the page shell: the cookies are HttpOnly
  // and every API call is verified by the backend (signature, issuer, audience,
  // expiry), so a forged cookie opens nothing.
  if (!signedIn) {
    const login = new URL('/login', request.url);
    login.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  // Anything under public/ (images, fonts, etc.) is a static asset, not a
  // route — it must never hit the auth redirect. `/api` has its own auth
  // (the auth routes and the authenticated backend proxy).
  matcher: ['/((?!api|socket.io|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)'],
};
