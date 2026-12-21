import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import LoginPage from '@/app/(auth)/login/page';
import NicknamePage from '@/app/(auth)/auth/nickname/page';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const replace = jest.fn();
let search = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, socialProviders: jest.fn(), login: jest.fn(), nicknameAvailable: jest.fn(), setNickname: jest.fn() },
    },
  };
});
const auth = api.auth as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  useAuth.setState({ user: null, isLoading: false });
});

describe('login — quick access buttons', () => {
  it('Google and GitHub are links to the start route when configured', async () => {
    auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
    search = 'redirect=%2Franking';
    render(<LoginPage />);
    await screen.findByTestId('social-google');
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    expect(screen.getByTestId('social-google')).toHaveAttribute('href', '/api/auth/google/start?redirect=%2Franking');
    expect(screen.getByTestId('social-github')).toHaveAttribute('href', '/api/auth/github/start?redirect=%2Franking');
  });

  it('a provider without credentials is shown disabled, not as a dead link', async () => {
    auth.socialProviders.mockResolvedValue({ providers: ['google'] });
    render(<LoginPage />);
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    const gh = screen.getByTestId('social-github');
    expect(gh.tagName).toBe('BUTTON');
    expect(gh).toBeDisabled();
  });

  it('SSO button is hidden from the login view', async () => {
    auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
    render(<LoginPage />);
    await screen.findByTestId('social-google');
    expect(screen.queryByTestId('social-sso')).not.toBeInTheDocument();
  });

  it('shows why a quick access failed (from ?error=)', async () => {
    auth.socialProviders.mockResolvedValue({ providers: [] });
    search = 'error=social_unverified';
    render(<LoginPage />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('contraseña')));
  });

  it('an old account without a nickname is sent to pick one instead of getting in', async () => {
    auth.socialProviders.mockResolvedValue({ providers: [] });
    auth.login.mockResolvedValue({ status: 'needs_nickname' });
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText(/email o usuario/i), 'old@x.io');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: /^ingresar$/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/nickname?redirect=%2Fmapa'));
    expect(useAuth.getState().user).toBeNull();
  });
});

describe('nickname step', () => {
  it('validates the format as the user types and does not ask the server about an invalid one', async () => {
    render(<NicknamePage />);
    const input = screen.getByLabelText('Nickname');
    await userEvent.type(input, 'ab');
    await userEvent.tab();
    expect(screen.getByTestId('nickname-hint')).toHaveTextContent(/al menos 3/);
    expect(screen.getByRole('button', { name: /continuar/i })).toBeDisabled();
    expect(auth.nicknameAvailable).not.toHaveBeenCalled();
  });

  it('strips what the nickname cannot contain while typing', async () => {
    render(<NicknamePage />);
    await userEvent.type(screen.getByLabelText('Nickname'), 'Ana María!');
    expect(screen.getByLabelText('Nickname')).toHaveValue('AnaMara');
  });

  it('refuses a reserved word', async () => {
    render(<NicknamePage />);
    await userEvent.type(screen.getByLabelText('Nickname'), 'admin');
    await userEvent.tab();
    expect(screen.getByTestId('nickname-hint')).toHaveTextContent(/reservado/);
  });

  it('checks availability, blocks a taken nickname and lets a free one through', async () => {
    auth.nicknameAvailable.mockImplementation(async (n: string) => (n === 'taken_one' ? { available: false } : { available: true }));
    render(<NicknamePage />);
    const input = screen.getByLabelText('Nickname');
    await userEvent.type(input, 'taken_one');
    await waitFor(() => expect(screen.getByTestId('nickname-hint')).toHaveTextContent(/ya está en uso/));
    expect(screen.getByRole('button', { name: /continuar/i })).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, 'free_one');
    await waitFor(() => expect(screen.getByTestId('nickname-hint')).toHaveTextContent(/Disponible/));
    expect(screen.getByRole('button', { name: /continuar/i })).toBeEnabled();
  });

  it('saves the nickname, signs the user in and goes where they were heading', async () => {
    search = 'redirect=%2Franking';
    auth.nicknameAvailable.mockResolvedValue({ available: true });
    auth.setNickname.mockResolvedValue({ user: { id: 'u', email: 'a@b.c', role: 'user', nickname: 'free_one' } });
    render(<NicknamePage />);
    await userEvent.type(screen.getByLabelText('Nickname'), 'free_one');
    await waitFor(() => expect(screen.getByRole('button', { name: /continuar/i })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ranking'));
    expect(auth.setNickname).toHaveBeenCalledWith('free_one');
    expect(useAuth.getState().user?.nickname).toBe('free_one');
  });

  it('a nickname taken in the meantime keeps the user on the page', async () => {
    auth.nicknameAvailable.mockResolvedValue({ available: true });
    auth.setNickname.mockRejectedValue(new ApiError(409, 'Ese nickname ya está en uso'));
    render(<NicknamePage />);
    await userEvent.type(screen.getByLabelText('Nickname'), 'racing');
    await waitFor(() => expect(screen.getByRole('button', { name: /continuar/i })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));
    await waitFor(() => expect(screen.getByTestId('nickname-hint')).toHaveTextContent(/ya está en uso/));
    expect(replace).not.toHaveBeenCalled();
  });

  it('an expired ticket sends the user back to sign in', async () => {
    auth.nicknameAvailable.mockResolvedValue({ available: true });
    auth.setNickname.mockRejectedValue(new ApiError(401, 'Tu sesión de registro caducó. Vuelve a iniciar sesión.'));
    render(<NicknamePage />);
    await userEvent.type(screen.getByLabelText('Nickname'), 'late_one');
    await waitFor(() => expect(screen.getByRole('button', { name: /continuar/i })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
  });
});

describe('register — quick access buttons (same ones as the login)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const RegisterPage = require('@/app/(auth)/register/page').default as React.ComponentType;

  it('shows the "o" separator and Google / GitHub side by side, as links to the same start route', async () => {
    auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
    search = 'redirect=/ranking';
    render(<RegisterPage />);
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    expect(screen.getByTestId('social-google')).toHaveAttribute('href', '/api/auth/google/start?redirect=%2Franking');
    expect(screen.getByTestId('social-github')).toHaveAttribute('href', '/api/auth/github/start?redirect=%2Franking');
    expect(screen.getByText('o')).toBeInTheDocument();
    // One row, two equal columns: both buttons are children of the same two-column grid.
    const grid = screen.getByTestId('social-google').parentElement as HTMLElement;
    expect(grid).toBe(screen.getByTestId('social-github').parentElement);
    expect(grid.className).toContain('grid-cols-2');
  });

  it('a redirect that is not a local path falls back to /mapa', async () => {
    auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
    search = 'redirect=https://evil.example/x';
    render(<RegisterPage />);
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    expect(screen.getByTestId('social-google')).toHaveAttribute('href', '/api/auth/google/start?redirect=%2Fmapa');
  });

  it('a provider without credentials is disabled, and so are both while the list is unavailable', async () => {
    auth.socialProviders.mockResolvedValue({ providers: ['google'] });
    const { unmount } = render(<RegisterPage />);
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    expect(screen.getByTestId('social-github')).toBeDisabled();
    unmount();
    auth.socialProviders.mockRejectedValue(new Error('down'));
    render(<RegisterPage />);
    await waitFor(() => expect(screen.getByTestId('social-google')).toHaveAttribute('title', 'Google no está configurado'));
    expect(screen.getByTestId('social-google')).toBeDisabled();
    expect(screen.getByTestId('social-github')).toBeDisabled();
  });

  it('keeps the manual form: its fields are still there', async () => {
    auth.socialProviders.mockResolvedValue({ providers: [] });
    render(<RegisterPage />);
    for (const id of ['email', 'nickname', 'password', 'confirmPassword']) {
      expect(document.getElementById(id)).not.toBeNull();
    }
    await waitFor(() => expect(auth.socialProviders).toHaveBeenCalled());
  });
});

describe('login — the failure stays next to the form', () => {

  it('lets the person show and hide the password', async () => {
    render(<LoginPage />);
    const field = screen.getByLabelText('Contraseña');
    expect(field).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(field).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar contraseña' }));
    expect(field).toHaveAttribute('type', 'password');
  });
  it('shows the reason in an alert and marks both fields invalid (the toast alone would vanish)', async () => {
    auth.socialProviders.mockResolvedValue({ providers: [] });
    auth.login.mockRejectedValue(new ApiError(401, 'Credenciales inválidas'));
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email o usuario'), 'ana@x.com');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'mala-clave');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));

    const alert = await screen.findByTestId('login-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Credenciales inválidas');
    expect(screen.getByLabelText('Email o usuario')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('aria-invalid', 'true');
    expect(toast.error).toHaveBeenCalledWith('Credenciales inválidas');

    // Editing a field clears its invalid mark.
    await userEvent.type(screen.getByLabelText('Contraseña'), 'x');
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('aria-invalid', 'false');
  });
});

describe('login — email or nickname', () => {
  const submit = async (identifier: string) => {
    auth.socialProviders.mockResolvedValue({ providers: [] });
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email o usuario'), identifier);
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Secreta-123');
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  };

  it('keeps the label and offers a placeholder that names both options', async () => {
    auth.socialProviders.mockResolvedValue({ providers: [] });
    render(<LoginPage />);
    const field = screen.getByLabelText('Email o usuario');
    expect(field).toHaveAttribute('type', 'text'); // not type=email: a nickname has no "@"
    expect(field).toHaveAttribute('placeholder', 'Correo electrónico o nickname');
  });

  it('sends a nickname as typed (trimmed), with no e-mail format check before the request', async () => {
    auth.login.mockResolvedValue({ user: { id: 'u', role: 'user' } });
    await submit('  Kreighner ');
    await waitFor(() => expect(auth.login).toHaveBeenCalledWith('Kreighner', 'Secreta-123'));
    expect(replace).toHaveBeenCalledWith('/mapa');
  });

  it('sends an e-mail the same way', async () => {
    auth.login.mockResolvedValue({ user: { id: 'u', role: 'user' } });
    await submit('ana@correo.com');
    await waitFor(() => expect(auth.login).toHaveBeenCalledWith('ana@correo.com', 'Secreta-123'));
  });

  it('a 401 shows the server message, keeps the user on /login and re-enables the button', async () => {
    auth.login.mockRejectedValue(new ApiError(401, 'Credenciales inválidas'));
    await submit('Kreighner');
    expect(await screen.findByText('Credenciales inválidas')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(useAuth.getState().user).toBeNull();
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
  });
});
