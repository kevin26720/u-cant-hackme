/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { middleware, config } from '@/middleware';

function makeRequest(pathname: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost${pathname}`, cookie ? { headers: { cookie } } : undefined);
}

const SIGNED_IN = 'ctf_at=access-token';
const CAN_REFRESH = 'ctf_rt=refresh-token';

describe('middleware — public routes', () => {
  it.each(['/', '/mapa', '/eventos', '/recompensas', '/documentation'])('allows %s without a session', async (path) => {
    const res = await middleware(makeRequest(path));
    expect(res.status).not.toBe(307);
  });
});

describe('middleware — the platform login and register screens', () => {
  it.each(['/login', '/register'])('shows %s to someone without a session', async (path) => {
    const res = await middleware(makeRequest(path));
    expect(res.status).not.toBe(307);
  });

  it.each(['/login', '/register'])('sends a signed-in user from %s to the map', async (path) => {
    const res = await middleware(makeRequest(path, SIGNED_IN));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location') ?? '').pathname).toBe('/mapa');
  });
});

describe('middleware — protected routes redirect to the platform login', () => {
  it.each(['/labs', '/dashboard', '/profile', '/admin'])('redirects %s when signed out', async (path) => {
    const res = await middleware(makeRequest(path));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('redirect')).toBe(path);
  });

  it('never redirects out to an identity provider', async () => {
    const res = await middleware(makeRequest('/labs'));
    expect(new URL(res.headers.get('location') ?? '').origin).toBe('http://localhost');
  });

  it('keeps the original path and query in the redirect param', async () => {
    const res = await middleware(makeRequest('/labs/some-id?tab=1'));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.searchParams.get('redirect')).toBe('/labs/some-id?tab=1');
  });
});

describe('middleware — authenticated requests', () => {
  it.each(['/labs', '/admin'])('does not redirect %s with an access token', async (path) => {
    const res = await middleware(makeRequest(path, SIGNED_IN));
    expect(res.status).not.toBe(307);
  });

  it('lets a request through when only the refresh token is left (the proxy renews the session)', async () => {
    const res = await middleware(makeRequest('/labs', CAN_REFRESH));
    expect(res.status).not.toBe(307);
  });

  it('an unrelated "token" cookie is not a session', async () => {
    const res = await middleware(makeRequest('/labs', 'token=forged'));
    expect(res.status).toBe(307);
  });
});

describe('middleware — config.matcher exclusions', () => {
  const pattern = new RegExp(`^${config.matcher[0]}$`);

  it.each(['/api/auth/login', '/api/labs/templates', '/_next/static/file.js', '/logo.png'])(
    'does not run on %s',
    (path) => {
      expect(pattern.test(path)).toBe(false);
    },
  );

  it('runs on app pages', () => {
    expect(pattern.test('/labs')).toBe(true);
  });
});

describe('middleware — the nickname step', () => {
  it('is reachable without a session (ticket cookie) and with one (old account)', async () => {
    expect((await middleware(makeRequest('/auth/nickname'))).status).not.toBe(307);
    expect((await middleware(makeRequest('/auth/nickname', SIGNED_IN))).status).not.toBe(307);
  });

  it('does not open the rest of /auth/*', async () => {
    const res = await middleware(makeRequest('/auth/other'));
    expect(res.status).toBe(307);
  });
});
