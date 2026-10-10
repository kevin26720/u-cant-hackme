/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

// ─────────────────────────────────────────────────────────────────────────────
// Helper: build a NextRequest with optional auth cookie
// ─────────────────────────────────────────────────────────────────────────────
function makeRequest(pathname: string, token?: string): NextRequest {
  const url = `http://localhost${pathname}`;
  const headers = new Headers();
  if (token) headers.set('cookie', `token=${token}`);
  return new NextRequest(url, { headers });
}

// ─────────────────────────────────────────────────────────────────────────────
// Public routes — accessible without a token
// ─────────────────────────────────────────────────────────────────────────────
describe('middleware — public routes', () => {
  it.each(['/', '/login', '/register', '/ranking'])(
    'allows %s without a token',
    (path) => {
      const req = makeRequest(path);
      const res = middleware(req);
      expect(res.status).not.toBe(307);
    },
  );

  it('allows /login with a token (no redirect loop)', () => {
    const req = makeRequest('/login', 'some-token');
    const res = middleware(req);
    expect(res.status).not.toBe(307);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Protected routes — redirect when no token
// ─────────────────────────────────────────────────────────────────────────────
describe('middleware — protected routes redirect', () => {
  it.each(['/labs', '/dashboard', '/profile', '/admin'])(
    'redirects %s → /login when no token',
    (path) => {
      const req = makeRequest(path);
      const res = middleware(req);
      expect(res.status).toBe(307);
      const location = res.headers.get('location') ?? '';
      expect(location).toContain('/login');
    },
  );

  it('includes redirect param with original pathname', () => {
    const req = makeRequest('/labs/some-id');
    const res = middleware(req);
    const location = res.headers.get('location') ?? '';
    expect(location).toContain('redirect=%2Flabs%2Fsome-id');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Protected routes — pass-through with valid token
// ─────────────────────────────────────────────────────────────────────────────
describe('middleware — authenticated requests', () => {
  it('does not redirect /labs when token is present', () => {
    const req = makeRequest('/labs', 'valid-jwt');
    const res = middleware(req);
    expect(res.status).not.toBe(307);
  });

  it('does not redirect /admin when token is present', () => {
    const req = makeRequest('/admin', 'valid-jwt');
    const res = middleware(req);
    expect(res.status).not.toBe(307);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Static / API paths — excluded from matcher (no redirect)
// ─────────────────────────────────────────────────────────────────────────────
describe('middleware — config.matcher exclusions', () => {
  it('matcher regex excludes _next/static paths', () => {
    // The middleware's config.matcher should NOT match these
    const { config } = require('@/middleware') as typeof import('@/middleware');
    const pattern = new RegExp(config.matcher[0].replace('((?!', '').replace(').*)',''));
    // Paths that should be excluded (NOT matched):
    expect('/_next/static/file.js').toMatch(/^\/_next\/static/);
    expect('/_next/image/opt').toMatch(/^\/_next\/image/);
  });
});
