// ─── Mocks ─────────────────────────────────────────────────────────────────
jest.mock('next/navigation', () => ({
  useRouter: jest.fn(() => ({ push: mockPush })),
}));

jest.mock('@/lib/api', () => ({
  api: { auth: { register: jest.fn() } },
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) { super(message); }
  },
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegisterPage from '@/app/(auth)/register/page';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api, ApiError } = require('@/lib/api') as {
  api: { auth: { register: jest.Mock } };
  ApiError: new (status: number, msg: string) => Error & { status: number };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toast } = require('sonner') as { toast: { success: jest.Mock; error: jest.Mock } };

const mockPush = jest.fn();

beforeEach(() => jest.clearAllMocks());

// ─────────────────────────────────────────────────────────────────────────────
// Rendering
// ─────────────────────────────────────────────────────────────────────────────
describe('RegisterPage — rendering', () => {
  it('renders email, password and confirm-password inputs', () => {
    render(<RegisterPage />);
    expect(screen.getByPlaceholderText(/operator@ops.range/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/min\. 8 characters/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/repeat password/i)).toBeInTheDocument();
  });

  it('renders the submit button', () => {
    render(<RegisterPage />);
    expect(screen.getByRole('button', { name: /register operator/i })).toBeInTheDocument();
  });

  it('renders a link to /login', () => {
    render(<RegisterPage />);
    const link = screen.getByRole('link', { name: /sign in/i });
    expect(link).toHaveAttribute('href', '/login');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Successful registration
// ─────────────────────────────────────────────────────────────────────────────
describe('RegisterPage — successful registration', () => {
  it('calls api.auth.register with email and password', async () => {
    api.auth.register.mockResolvedValueOnce({ message: 'Registration successful' });

    render(<RegisterPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'new@user.com');
    await userEvent.type(screen.getByPlaceholderText(/min\. 8 characters/i), 'password123');
    await userEvent.type(screen.getByPlaceholderText(/repeat password/i), 'password123');
    fireEvent.submit(screen.getByRole('button'));

    await waitFor(() =>
      expect(api.auth.register).toHaveBeenCalledWith('new@user.com', 'password123'),
    );
  });

  it('shows success toast and redirects to /login', async () => {
    api.auth.register.mockResolvedValueOnce({ message: 'Registration successful' });

    render(<RegisterPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'new@user.com');
    await userEvent.type(screen.getByPlaceholderText(/min\. 8 characters/i), 'password123');
    await userEvent.type(screen.getByPlaceholderText(/repeat password/i), 'password123');
    fireEvent.submit(screen.getByRole('button'));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Account created! Please sign in.');
      expect(mockPush).toHaveBeenCalledWith('/login');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Password mismatch
// ─────────────────────────────────────────────────────────────────────────────
describe('RegisterPage — password mismatch', () => {
  it('shows error toast when passwords do not match', async () => {
    render(<RegisterPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'new@user.com');
    await userEvent.type(screen.getByPlaceholderText(/min\. 8 characters/i), 'password123');
    await userEvent.type(screen.getByPlaceholderText(/repeat password/i), 'different456');
    fireEvent.submit(screen.getByRole('button'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Passwords do not match'),
    );
  });

  it('does NOT call api.auth.register on mismatch', async () => {
    render(<RegisterPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'new@user.com');
    await userEvent.type(screen.getByPlaceholderText(/min\. 8 characters/i), 'pass1111');
    await userEvent.type(screen.getByPlaceholderText(/repeat password/i), 'pass2222');
    fireEvent.submit(screen.getByRole('button'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(api.auth.register).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API errors
// ─────────────────────────────────────────────────────────────────────────────
describe('RegisterPage — API errors', () => {
  it('shows ApiError message on 409 conflict', async () => {
    api.auth.register.mockRejectedValueOnce(new ApiError(409, 'Email already registered'));

    render(<RegisterPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'dup@user.com');
    await userEvent.type(screen.getByPlaceholderText(/min\. 8 characters/i), 'password123');
    await userEvent.type(screen.getByPlaceholderText(/repeat password/i), 'password123');
    fireEvent.submit(screen.getByRole('button'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Email already registered'),
    );
  });

  it('shows generic error on unknown errors', async () => {
    api.auth.register.mockRejectedValueOnce(new Error('Network failure'));

    render(<RegisterPage />);
    await userEvent.type(screen.getByPlaceholderText(/operator@ops.range/i), 'new@user.com');
    await userEvent.type(screen.getByPlaceholderText(/min\. 8 characters/i), 'password123');
    await userEvent.type(screen.getByPlaceholderText(/repeat password/i), 'password123');
    fireEvent.submit(screen.getByRole('button'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Registration failed'),
    );
  });
});
