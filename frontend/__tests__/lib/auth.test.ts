// The session lives in Logto's HttpOnly cookie; the store only mirrors the
// identity resolved through the proxied backend (/auth/me).
jest.mock('@/lib/api', () => ({
  api: {
    auth: {
      me: jest.fn(),
    },
  },
}));

import { act, renderHook } from '@testing-library/react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';

const mockMe = (api as unknown as { auth: { me: jest.Mock } }).auth.me;

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: null, isLoading: true });
});

describe('useAuth — initial state', () => {
  it('has user=null by default', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.user).toBeNull();
  });

  it('isLoading starts as true', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.isLoading).toBe(true);
  });

  it('never exposes a token to client code', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current).not.toHaveProperty('token');
    expect(result.current).not.toHaveProperty('setAuth');
  });
});

describe('useAuth.clearAuth()', () => {
  it('resets the user and stops loading', () => {
    useAuth.setState({ user: { id: '1', email: 'a@b.com', role: 'user' }, isLoading: true });
    const { result } = renderHook(() => useAuth());

    act(() => { result.current.clearAuth(); });

    expect(result.current.user).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });
});

describe('useAuth.loadUser()', () => {
  it('sets the user from /auth/me', async () => {
    mockMe.mockResolvedValueOnce({ id: '2', email: 'x@y.com', role: 'admin' });
    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(mockMe).toHaveBeenCalledTimes(1);
    expect(result.current.user).toEqual({ id: '2', email: 'x@y.com', role: 'admin' });
    expect(result.current.isLoading).toBe(false);
  });

  it('clears the user on API error', async () => {
    useAuth.setState({ user: { id: '1', email: 'a@b.com', role: 'user' } });
    mockMe.mockRejectedValueOnce(new Error('401 Unauthorized'));
    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(result.current.user).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it('clears the user on network error', async () => {
    mockMe.mockRejectedValueOnce(new Error('Network Error'));
    const { result } = renderHook(() => useAuth());

    await act(async () => { await result.current.loadUser(); });

    expect(result.current.user).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });
});
