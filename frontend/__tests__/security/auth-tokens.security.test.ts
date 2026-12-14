/**
 * SECURITY TEST SUITE — Session & Token Handling
 *
 * The session lives in HttpOnly cookies managed server-side. Validates:
 * - No token is ever stored by client code (cookie, localStorage, sessionStorage)
 * - The client never builds an Authorization header
 * - The client store holds no token and has no way to set one
 * - Expired/invalid sessions clear the identity
 * - Tokens never travel in URLs
 */

jest.mock('@/lib/api', () => ({
  api: { auth: { me: jest.fn() } },
}));

import { act, renderHook } from '@testing-library/react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';

const mockMe = (api as unknown as { auth: { me: jest.Mock } }).auth.me;

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: null, isLoading: true });
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('Token Storage Security', () => {
  it('store exposes no token and no way to set one', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current).not.toHaveProperty('token');
    expect(result.current).not.toHaveProperty('setAuth');
  });

  it('loading a user does not write any token to web storage or document.cookie', async () => {
    mockMe.mockResolvedValueOnce({ id: '1', email: 'a@b.com', role: 'user' });
    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    for (const key of ['token', 'access_token', 'jwt']) {
      expect(localStorage.getItem(key)).toBeNull();
      expect(sessionStorage.getItem(key)).toBeNull();
    }
    expect(document.cookie).not.toContain('token=');
  });
});

describe('Cleanup on logout', () => {
  it('clearAuth nullifies the user', () => {
    useAuth.setState({ user: { id: '1', email: 'a@b.com', role: 'user' } });
    const { result } = renderHook(() => useAuth());
    act(() => { result.current.clearAuth(); });
    expect(result.current.user).toBeNull();
  });
});

describe('Expired / invalid session handling', () => {
  it('loadUser clears the user when /auth/me returns 401', async () => {
    useAuth.setState({ user: { id: '1', email: 'a@b.com', role: 'user' } });
    mockMe.mockRejectedValueOnce(Object.assign(new Error('401'), { status: 401 }));

    const { result } = renderHook(() => useAuth());
    await act(async () => { await result.current.loadUser(); });

    expect(result.current.user).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('loadUser clears the user on network error', async () => {
    mockMe.mockRejectedValueOnce(new Error('Network Error'));

    const { result } = renderHook(() => useAuth());
    await act(async () => { await result.current.loadUser(); });

    expect(result.current.user).toBeNull();
  });
});

describe('Token NOT exposed', () => {
  const actual = () => jest.requireActual<typeof import('@/lib/api')>('@/lib/api').api;

  it('requests never carry an Authorization header or token in the URL', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: jest.fn().mockResolvedValue({ id: '1', email: 'a@b.com', role: 'user' }),
    } as unknown as Response);

    await actual().auth.me();

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).not.toMatch(/token=|access_token=|jwt=/);
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('a 401 clears the session and sends the user to the platform login page, not to an identity provider', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../../src/lib/api.ts'), 'utf8');
    expect(src).toContain('/login?redirect=');
    expect(src).toContain('/api/auth/sign-out');
    expect(src).not.toContain('sign-in');
    expect(src).not.toContain('js-cookie');
  });
});
