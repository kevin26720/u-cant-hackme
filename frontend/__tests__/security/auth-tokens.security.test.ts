/**
 * SECURITY TEST SUITE — Authentication Tokens & Cookie Security
 *
 * Validates:
 * - JWT stored in cookie, NOT in localStorage or URL
 * - Cookie sameSite flag prevents CSRF
 * - Token is cleared on logout
 * - Expired/tampered tokens are rejected
 * - Token is NOT exposed in page URLs
 */

// ─── Mocks must be hoisted before imports ────────────────────────────────────
jest.mock('js-cookie', () => ({
  get: jest.fn(),
  set: jest.fn(),
  remove: jest.fn(),
}));

jest.mock('@/lib/api', () => ({
  api: { auth: { me: jest.fn(), login: jest.fn(), register: jest.fn() } },
}));

import { act, renderHook } from '@testing-library/react';
import Cookies from 'js-cookie';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';

const mockCookies = Cookies as jest.Mocked<typeof Cookies>;
const mockMe = (api as { auth: { me: jest.Mock } }).auth.me;

beforeEach(() => {
  jest.clearAllMocks();
  mockCookies.get.mockReturnValue(undefined);
  useAuth.setState({ user: null, token: null, isLoading: true });
  localStorage.clear();
  sessionStorage.clear();
});

// ─────────────────────────────────────────────────────────────────────────────
// Token storage — MUST be cookie, NOT localStorage
// ─────────────────────────────────────────────────────────────────────────────
describe('Token Storage Security', () => {
  it('setAuth stores token in cookie (js-cookie.set)', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'jwt-abc');
    });
    expect(mockCookies.set).toHaveBeenCalledWith('token', 'jwt-abc', expect.anything());
  });

  it('token is NOT stored in localStorage', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'jwt-abc');
    });
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(localStorage.getItem('jwt')).toBeNull();
  });

  it('token is NOT stored in sessionStorage', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'jwt-abc');
    });
    expect(sessionStorage.getItem('token')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Cookie flags — SameSite protection (CSRF mitigation)
// ─────────────────────────────────────────────────────────────────────────────
describe('Cookie Security Flags', () => {
  it('cookie is set with sameSite: lax', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'tok');
    });
    expect(mockCookies.set).toHaveBeenCalledWith(
      'token', 'tok',
      expect.objectContaining({ sameSite: 'lax' }),
    );
  });

  it('cookie has expires = 1 day (no indefinite session)', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'tok');
    });
    expect(mockCookies.set).toHaveBeenCalledWith(
      'token', 'tok',
      expect.objectContaining({ expires: 1 }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Token cleared on logout
// ─────────────────────────────────────────────────────────────────────────────
describe('Token Cleanup on Logout', () => {
  it('clearAuth removes the cookie', () => {
    const { result } = renderHook(() => useAuth());
    act(() => { result.current.clearAuth(); });
    expect(mockCookies.remove).toHaveBeenCalledWith('token');
  });

  it('clearAuth nullifies user and token in state', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'tok');
    });
    act(() => { result.current.clearAuth(); });
    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Token handling on API error (expired/revoked JWT)
// ─────────────────────────────────────────────────────────────────────────────
describe('Expired / Tampered Token Handling', () => {
  it('loadUser clears cookie when /auth/me returns 401', async () => {
    mockCookies.get.mockReturnValue('expired-or-tampered');
    mockMe.mockRejectedValueOnce(Object.assign(new Error('401'), { status: 401 }));

    const { result } = renderHook(() => useAuth());
    await act(async () => { await result.current.loadUser(); });

    expect(mockCookies.remove).toHaveBeenCalledWith('token');
    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
  });

  it('loadUser clears cookie on network error', async () => {
    mockCookies.get.mockReturnValue('some-token');
    mockMe.mockRejectedValueOnce(new Error('Network Error'));

    const { result } = renderHook(() => useAuth());
    await act(async () => { await result.current.loadUser(); });

    expect(mockCookies.remove).toHaveBeenCalledWith('token');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Token NOT exposed in URLs
// ─────────────────────────────────────────────────────────────────────────────
describe('Token NOT in URLs', () => {
  it('api.auth.login does not append token to URL query string', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: jest.fn().mockResolvedValue({
        access_token: 'secret-jwt',
        user: { id: '1', email: 'a@b.com', role: 'user' },
      }),
    } as unknown as Response);

    const { api: realApi } = jest.requireActual<typeof import('@/lib/api')>('@/lib/api');
    await realApi.auth.login('a@b.com', 'pass').catch(() => { /* ignore */ });

    const fetchCalls = (global.fetch as jest.Mock).mock.calls;
    if (fetchCalls.length > 0) {
      const calledUrl: string = fetchCalls[0][0];
      expect(calledUrl).not.toContain('token=');
      expect(calledUrl).not.toContain('access_token=');
      expect(calledUrl).not.toContain('jwt=');
    }
  });
});
