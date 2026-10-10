// ─── Mocks must be declared before imports (jest hoists them) ────────────────
jest.mock('js-cookie', () => ({
  get: jest.fn(),
  set: jest.fn(),
  remove: jest.fn(),
}));

jest.mock('@/lib/api', () => ({
  api: {
    auth: {
      me: jest.fn(),
    },
  },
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
  // Reset the zustand store to clean state before each test
  useAuth.setState({ user: null, token: null, isLoading: true });
});

// ─────────────────────────────────────────────────────────────────────────────
// Initial state
// ─────────────────────────────────────────────────────────────────────────────
describe('useAuth — initial state', () => {
  it('has user=null and token=null by default', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
  });

  it('isLoading starts as true', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.isLoading).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// setAuth
// ─────────────────────────────────────────────────────────────────────────────
describe('useAuth.setAuth()', () => {
  it('stores user and token in state', () => {
    const { result } = renderHook(() => useAuth());

    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'jwt-token');
    });

    expect(result.current.user).toEqual({ id: '1', email: 'a@b.com', role: 'user' });
    expect(result.current.token).toBe('jwt-token');
    expect(result.current.isLoading).toBe(false);
  });

  it('writes token to cookie with sameSite: lax', () => {
    const { result } = renderHook(() => useAuth());

    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'jwt-token');
    });

    expect(mockCookies.set).toHaveBeenCalledWith(
      'token', 'jwt-token',
      expect.objectContaining({ sameSite: 'lax' }),
    );
  });

  it('writes cookie with expires: 1 day', () => {
    const { result } = renderHook(() => useAuth());

    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'jwt-token');
    });

    expect(mockCookies.set).toHaveBeenCalledWith(
      'token', 'jwt-token',
      expect.objectContaining({ expires: 1 }),
    );
  });

  it('sets isLoading to false', () => {
    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'tok');
    });
    expect(result.current.isLoading).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// clearAuth
// ─────────────────────────────────────────────────────────────────────────────
describe('useAuth.clearAuth()', () => {
  it('resets user and token to null', () => {
    const { result } = renderHook(() => useAuth());

    act(() => {
      result.current.setAuth({ id: '1', email: 'a@b.com', role: 'user' }, 'tok');
    });
    act(() => {
      result.current.clearAuth();
    });

    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
  });

  it('removes token cookie', () => {
    const { result } = renderHook(() => useAuth());
    act(() => { result.current.clearAuth(); });
    expect(mockCookies.remove).toHaveBeenCalledWith('token');
  });

  it('sets isLoading to false', () => {
    const { result } = renderHook(() => useAuth());
    act(() => { result.current.clearAuth(); });
    expect(result.current.isLoading).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// loadUser
// ─────────────────────────────────────────────────────────────────────────────
describe('useAuth.loadUser()', () => {
  it('skips API call and sets isLoading=false when no token cookie', async () => {
    mockCookies.get.mockReturnValue(undefined);
    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(mockMe).not.toHaveBeenCalled();
    expect(result.current.user).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('sets user from /auth/me when token exists', async () => {
    mockCookies.get.mockReturnValue('valid-token');
    mockMe.mockResolvedValueOnce({ id: '2', email: 'x@y.com', role: 'admin' });

    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(result.current.user).toEqual({ id: '2', email: 'x@y.com', role: 'admin' });
    expect(result.current.isLoading).toBe(false);
  });

  it('clears user, token and cookie on API error', async () => {
    mockCookies.get.mockReturnValue('expired-token');
    mockMe.mockRejectedValueOnce(new Error('401 Unauthorized'));

    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
    expect(mockCookies.remove).toHaveBeenCalledWith('token');
    expect(result.current.isLoading).toBe(false);
  });

  it('clears cookie on network error', async () => {
    mockCookies.get.mockReturnValue('some-token');
    mockMe.mockRejectedValueOnce(new Error('Network Error'));

    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(mockCookies.remove).toHaveBeenCalledWith('token');
  });
});
