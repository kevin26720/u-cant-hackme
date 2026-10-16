/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';

const mockGetLogtoContext = jest.fn();

// virtual: the package only declares an ESM "import" export, which Jest's resolver can't see
jest.mock(
  '@logto/next/edge',
  () => ({
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({ getLogtoContext: mockGetLogtoContext })),
  }),
  { virtual: true },
);
jest.mock('@/lib/logto', () => ({ getLogtoConfig: () => ({}) }));

import { middleware, config } from '@/middleware';

function makeRequest(pathname: string): NextRequest {
  return new NextRequest(`http://localhost${pathname}`);
}

const signedOut = () => mockGetLogtoContext.mockResolvedValue({ isAuthenticated: false });
const signedIn = () => mockGetLogtoContext.mockResolvedValue({ isAuthenticated: true });

beforeEach(() => {
  mockGetLogtoContext.mockReset();
  signedOut();
});

describe('middleware — public routes', () => {
  it.each(['/', '/mapa', '/eventos', '/recompensas'])('allows %s without a session', async (path) => {
    const res = await middleware(makeRequest(path));
    expect(res.status).not.toBe(307);
    expect(mockGetLogtoContext).not.toHaveBeenCalled();
  });

  it.each(['/login', '/register'])('no longer treats %s as public', async (path) => {
    const res = await middleware(makeRequest(path));
    expect(res.status).toBe(307);
  });
});

describe('middleware — protected routes redirect to Logto sign-in', () => {
  it.each(['/labs', '/dashboard', '/profile', '/admin'])('redirects %s when signed out', async (path) => {
    const res = await middleware(makeRequest(path));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.pathname).toBe('/api/auth/sign-in');
    expect(location.searchParams.get('redirect')).toBe(path);
  });

  it('keeps the original path and query in the redirect param', async () => {
    const res = await middleware(makeRequest('/labs/some-id?tab=1'));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.searchParams.get('redirect')).toBe('/labs/some-id?tab=1');
  });
});

describe('middleware — authenticated requests', () => {
  it.each(['/labs', '/admin'])('does not redirect %s with a valid session', async (path) => {
    signedIn();
    const res = await middleware(makeRequest(path));
    expect(res.status).not.toBe(307);
  });

  it('a forged "token" cookie is not enough', async () => {
    const req = new NextRequest('http://localhost/labs', { headers: { cookie: 'token=forged' } });
    const res = await middleware(req);
    expect(res.status).toBe(307);
  });
});

describe('middleware — config.matcher exclusions', () => {
  const pattern = new RegExp(`^${config.matcher[0]}$`);

  it.each(['/api/auth/sign-in', '/api/labs/templates', '/_next/static/file.js', '/logo.png'])(
    'does not run on %s',
    (path) => {
      expect(pattern.test(path)).toBe(false);
    },
  );

  it('runs on app pages', () => {
    expect(pattern.test('/labs')).toBe(true);
  });
});
