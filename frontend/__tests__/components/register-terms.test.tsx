import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegisterPage from '@/app/(auth)/register/page';
import LoginPage from '@/app/(auth)/login/page';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, auth: { ...actual.api.auth, socialProviders: jest.fn(), register: jest.fn() } } };
});
const auth = api.auth as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: null, isLoading: false });
  auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
});

const fill = async () => {
  await userEvent.type(screen.getByLabelText('Email'), 'nuevo@correo.com');
  await userEvent.type(screen.getByLabelText('Nickname'), 'nuevo_user');
  await userEvent.type(screen.getByLabelText('Contraseña'), 'Passw0rd-ok');
  await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'Passw0rd-ok');
};
const box = () => screen.getByRole('checkbox', { name: 'Acepto los términos y condiciones de la plataforma' });

describe('register — terms and conditions', () => {
  it('has an unchecked, labelled checkbox right before the "Crear cuenta" button', () => {
    render(<RegisterPage />);
    expect(box()).not.toBeChecked();
    expect(box()).toHaveAttribute('aria-required', 'true');
    const submit = screen.getByRole('button', { name: 'Crear cuenta' });
    // document order: the checkbox comes before the submit button, and after the last field
    expect(box().compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByLabelText('Confirmar contraseña').compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the link goes to the terms section in a new tab (the form is not lost) and does not tick the box', async () => {
    render(<RegisterPage />);
    const link = screen.getByRole('link', { name: 'Leer los términos' });
    expect(link).toHaveAttribute('href', '/documentation#terminos');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(link.closest('label')).toBeNull();
    link.addEventListener('click', (e) => e.preventDefault()); // jsdom cannot navigate
    await userEvent.click(link);
    expect(box()).not.toBeChecked();
  });

  it('without the box the submit is blocked: a visible error, the box focused, and nothing is sent', async () => {
    render(<RegisterPage />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(auth.register).not.toHaveBeenCalled();
    expect(await screen.findByTestId('terms-error')).toHaveTextContent('Debes aceptar los términos y condiciones para crear tu cuenta.');
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    expect(box()).toHaveFocus();
  });

  it('ticking the box clears the error and the sign-up goes through with the same data as before', async () => {
    auth.register.mockResolvedValue({ user: { id: 'u', email: 'nuevo@correo.com', role: 'user' } });
    render(<RegisterPage />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await screen.findByTestId('terms-error');
    await userEvent.click(box());
    expect(screen.queryByTestId('terms-error')).toBeNull();
    expect(box()).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(auth.register).toHaveBeenCalledWith('nuevo@correo.com', 'Passw0rd-ok', 'nuevo_user'));
    expect(replace).toHaveBeenCalledWith('/mapa');
  });

  it('unticking it again blocks the submit again; the Space key toggles it from the keyboard', async () => {
    render(<RegisterPage />);
    await fill();
    box().focus();
    await userEvent.keyboard(' ');
    expect(box()).toBeChecked();
    await userEvent.keyboard(' ');
    expect(box()).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(auth.register).not.toHaveBeenCalled();
    expect(screen.getByTestId('terms-error')).toBeInTheDocument();
  });

  it('the other checks still come first: a reserved staff e-mail is refused whatever the box says', async () => {
    render(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'nuevo@uchm.com');
    await userEvent.type(screen.getByLabelText('Nickname'), 'falso_mod');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Passw0rd-ok');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'Passw0rd-ok');
    await userEvent.click(box());
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(auth.register).not.toHaveBeenCalled();
  });
});

describe('Google / GitHub — notice instead of a checkbox', () => {
  it('/register states that continuing with a provider accepts the terms; the buttons keep their links', async () => {
    render(<RegisterPage />);
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    const notice = screen.getByTestId('social-terms-notice');
    expect(notice).toHaveTextContent('Al continuar con Google o GitHub aceptas los términos y condiciones de la plataforma.');
    const link = notice.querySelector('a')!;
    expect(link).toHaveAttribute('href', '/documentation#terminos');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('social-google')).toHaveAttribute('href', '/api/auth/google/start?redirect=%2Fmapa');
    expect(screen.getByTestId('social-github')).toHaveAttribute('href', '/api/auth/github/start?redirect=%2Fmapa');
  });

  it('/login has the same notice (the same button also creates the account for a new e-mail)', async () => {
    render(<LoginPage />);
    await waitFor(() => expect(screen.getByTestId('social-google').tagName).toBe('A'));
    expect(screen.getByTestId('social-terms-notice')).toHaveTextContent('aceptas los términos y condiciones de la plataforma');
    expect(screen.queryByRole('checkbox')).toBeNull(); // the sign-in form has no checkbox
  });
});
