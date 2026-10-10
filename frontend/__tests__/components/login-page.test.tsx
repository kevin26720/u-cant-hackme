'use client';
// ─── Mocks ─────────────────────────────────────────────────────────────────
jest.mock('next/navigation', () => ({
  useRouter: jest.fn(() => ({ push: mockPush })),
  useSearchParams: jest.fn(() => ({ get: mockSearchParamsGet })),
}));

jest.mock('@/lib/api', () => ({
  api: { auth: { login: jest.fn() } },
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) { super(message); }
  },
}));

jest.mock('@/lib/auth', () => ({
  useAuth: jest.fn(() => ({ setAuth: mockSetAuth })),
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from '@/app/(auth)/login/page';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api, ApiError } = require('@/lib/api') as {
  api: { auth: { login: jest.Mock } };
  ApiError: new (status: number, msg: string) => Error & { status: number };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toast } = require('sonner') as { toast: { success: jest.Mock; error: jest.Mock } };

const mockPush = jest.fn();
const mockSearchParamsGet = jest.fn().mockReturnValue(null);
const mockSetAuth = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockSearchParamsGet.mockReturnValue(null);
});

// ─────────────────────────────────────────────────────────────────────────────
// Rendering
// ─────────────────────────────────────────────────────────────────────────────
describe('LoginPage — rendering', () => {
  it('renders email and password inputs', () => {
    render(<LoginPage />);
    expect(screen.getByPlaceholderText(/operator@ops.range/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/••••/)).toBeInTheDocument();
  });

  it('renders the submit button', () => {
    render(<LoginPage />);
    expect(screen.getByRole('button', { name: /access platform/i })).toBeInTheDocument();
  });

  it('renders a link to /register', () => {
    render(<LoginPage />);
    const link = screen.getByRole('link', { name: /register now/i });
    expect(link).toHaveAttribute('href', '/register');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Form submission — success
// ─────────────────────────────────────────────────────────────────────────────
describe('LoginPage — successful login', () => {
  it('calls api.auth.login with entered credentials', async () => {
    api.auth.login.mockResolvedValueOnce({
      access_token: 'jwt-abc',
      user: { id: '1', email: 'a@b.com', role: 'user' },
    });

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'mypassword');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() => {
      expect(api.auth.login).toHaveBeenCalledWith('a@b.com', 'mypassword');
    });
  });

  it('calls setAuth with token and user', async () => {
    const user = { id: '1', email: 'a@b.com', role: 'user' };
    api.auth.login.mockResolvedValueOnce({ access_token: 'jwt-abc', user });

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'mypassword');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() => {
      expect(mockSetAuth).toHaveBeenCalledWith(user, 'jwt-abc');
    });
  });

  it('shows success toast on login', async () => {
    api.auth.login.mockResolvedValueOnce({
      access_token: 'tok',
      user: { id: '1', email: 'a@b.com', role: 'user' },
    });

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'pass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Welcome back!'));
  });

  it('redirects to /labs by default after login', async () => {
    api.auth.login.mockResolvedValueOnce({
      access_token: 'tok',
      user: { id: '1', email: 'a@b.com', role: 'user' },
    });

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'pass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/labs'));
  });

  it('redirects to sanitized "redirect" param after login', async () => {
    mockSearchParamsGet.mockReturnValue('/profile');
    api.auth.login.mockResolvedValueOnce({
      access_token: 'tok',
      user: { id: '1', email: 'a@b.com', role: 'user' },
    });

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'pass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/profile'));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Form submission — failure
// ─────────────────────────────────────────────────────────────────────────────
describe('LoginPage — failed login', () => {
  it('shows error toast with ApiError message', async () => {
    api.auth.login.mockRejectedValueOnce(new ApiError(401, 'Invalid credentials'));

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'bad@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'wrongpass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Invalid credentials'),
    );
  });

  it('shows generic error message for unknown errors', async () => {
    api.auth.login.mockRejectedValueOnce(new Error('Network error'));

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'pass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Login failed'),
    );
  });

  it('does NOT call router.push on failed login', async () => {
    api.auth.login.mockRejectedValueOnce(new ApiError(401, 'Bad creds'));

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'wrongpass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(mockPush).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Loading state
// ─────────────────────────────────────────────────────────────────────────────
describe('LoginPage — loading state', () => {
  it('disables the button while loading', async () => {
    api.auth.login.mockImplementation(() => new Promise(() => {})); // never resolves

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'pass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() =>
      expect(screen.getByRole('button')).toBeDisabled(),
    );
  });

  it('shows AUTHENTICATING text while loading', async () => {
    api.auth.login.mockImplementation(() => new Promise(() => {}));

    render(<LoginPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'a@b.com');
    await userEvent.type(screen.getByPlaceholderText(/••••/), 'pass');
    fireEvent.submit(screen.getByRole('button', { name: /access platform/i }));

    await waitFor(() =>
      expect(screen.getByRole('button')).toHaveTextContent(/authenticating/i),
    );
  });
});
