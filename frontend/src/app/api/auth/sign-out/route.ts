import { signOut } from '@logto/next/server-actions';
import { baseUrl, getLogtoConfig } from '@/lib/logto';

export const dynamic = 'force-dynamic';

// Clears the HttpOnly session cookie and ends the session at Logto too.
// GET so a plain <a href> works; Logto's post-sign-out URI must be registered.
export async function GET() {
  await signOut(getLogtoConfig(), baseUrl);
}
