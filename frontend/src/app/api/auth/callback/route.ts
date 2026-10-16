import { NextRequest, NextResponse } from 'next/server';
import { handleSignIn } from '@logto/next/server-actions';
import { baseUrl, CALLBACK_PATH, getLogtoConfig } from '@/lib/logto';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    // Rebuild the URL from the configured public base so it matches the
    // redirect_uri sent at sign-in, regardless of the proxy's internal host.
    const url = new URL(`${baseUrl}${CALLBACK_PATH}${request.nextUrl.search}`);
    // Redirects to the postRedirectUri stored at sign-in time.
    await handleSignIn(getLogtoConfig(), url);
  } catch (error) {
    // redirect() throws NEXT_REDIRECT — let that one propagate.
    if (error instanceof Error && error.message === 'NEXT_REDIRECT') throw error;
    if (typeof error === 'object' && error && 'digest' in error) throw error;
    console.error('Logto callback failed', error);
    return NextResponse.redirect(new URL('/?auth_error=1', baseUrl));
  }
  return NextResponse.redirect(new URL('/mapa', baseUrl));
}
