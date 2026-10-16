import { NextRequest } from 'next/server';
import { signIn } from '@logto/next/server-actions';
import { baseUrl, callbackUrl, getLogtoConfig } from '@/lib/logto';
import { sanitizeRedirect } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  // sanitizeRedirect only lets same-origin relative paths through (no open redirect).
  const next = sanitizeRedirect(request.nextUrl.searchParams.get('redirect'));
  await signIn(getLogtoConfig(), {
    redirectUri: callbackUrl,
    postRedirectUri: `${baseUrl}${next}`,
    interactionMode: 'signIn',
  });
}
