import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// `/mapa` stays public/no-auth for now — it's being built standalone while
// there's no backend running to actually authenticate against. Wire it back
// behind auth once it's ready to be the real logged-in app screen.
const publicPaths = ['/login', '/register', '/mapa', '/eventos', '/recompensas'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('token')?.value;

  if (publicPaths.some((p) => pathname.startsWith(p)) || pathname === '/') {
    return NextResponse.next();
  }

  if (!token) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Anything under public/ (images, fonts, etc.) is a static asset, not a
  // route — it must never hit the auth redirect.
  matcher: ['/((?!api|socket.io|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)'],
};
