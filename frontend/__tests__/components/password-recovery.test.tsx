import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ForgotPasswordPage from '@/app/(auth)/forgot-password/page';
import RegisterPage from '@/app/(auth)/register/page';
import { RecoveryCodeModal, recoveryCodeFile } from '@/components/support/recovery-code-modal';
import { SecuritySection } from '@/components/settings/security-section';
import { AdminUsersTab, deleteUserText } from '@/components/skill-tree/admin/admin-users-tab';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canChangeOwnPassword, canLinkProviders, isStaffEmail } from '@/lib/roles';
import { toast } from 'sonner';

const replace = jest.fn();
let search = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));
jest.mock('@/components/skill-tree/app-shell', () => ({
  FIGMA: { accent: '#9BE801', base: '#0C1222', panel: '#222B42', edge: '#2A3350', muted: '#686B76', gold: '#C9A227' },
}));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: {
        ...actual.api.auth,
        resetPassword: jest.fn(), register: jest.fn(), changePassword: jest.fn(), regenerateRecoveryCode: jest.fn(),
        socialProviders: jest.fn(), me: jest.fn(), reportAccessProblem: jest.fn(), nicknameAvailable: jest.fn(),
      },
      admin: { ...actual.api.admin, users: jest.fn(), deleteUser: jest.fn(), toggleUser: jest.fn() },
    },
  };
});
const auth = api.auth as unknown as Record<string, jest.Mock>;
const admin = api.admin as unknown as Record<string, jest.Mock>;
const GENERIC = 'El correo o el código de recuperación no son correctos. Si no tienes tu código, pide ayuda a soporte.';

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
  useAuth.setState({ user: null, isLoading: false });
});

describe('RecoveryCodeModal', () => {
  it('cannot be dismissed until the person confirms they saved the code', async () => {
    const onDone = jest.fn();
    render(<RecoveryCodeModal code="ABCD-EFGH-JKLM-NPQR" email="a@b.io" onDone={onDone} />);
    expect(screen.getByTestId('recovery-code')).toHaveTextContent('ABCD-EFGH-JKLM-NPQR');
    const go = screen.getByRole('button', { name: 'Continuar' });
    expect(go).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(onDone).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(go);
    expect(onDone).toHaveBeenCalled();
  });
  it('the downloadable file carries the code and the account, never a password', () => {
    const txt = recoveryCodeFile('ABCD-EFGH-JKLM-NPQR', 'a@b.io');
    expect(txt).toContain('ABCD-EFGH-JKLM-NPQR');
    expect(txt).toContain('a@b.io');
    expect(txt).not.toMatch(/contraseña:/i);
  });
});

describe('register', () => {
  it('keeps the password rule visible while typing and says when it is met', async () => {
    render(<RegisterPage />);
    expect(screen.getByTestId('password-hint')).toHaveTextContent('Mínimo 8 caracteres (llevas 0)');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'corta');
    expect(screen.getByTestId('password-hint')).toHaveTextContent('llevas 5');
    await userEvent.type(screen.getByLabelText('Contraseña'), '-ya-larga');
    expect(screen.getByTestId('password-hint')).toHaveTextContent('Longitud correcta');
  });

  it('shows the recovery code before leaving and only then goes to the map', async () => {
    auth.register.mockResolvedValue({ user: { id: 'u', email: 'n@x.io', role: 'user' }, recovery_code: 'ABCD-EFGH-JKLM-NPQR' });
    render(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'n@x.io');
    await userEvent.type(screen.getByLabelText('Nickname'), 'nuevo_user');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Passw0rd-ok');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'Passw0rd-ok');
    await userEvent.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByTestId('recovery-code')).toHaveTextContent('ABCD-EFGH-JKLM-NPQR');
    expect(replace).not.toHaveBeenCalled();
    await userEvent.click(screen.getAllByRole('checkbox').pop()!); // the one of the recovery-code modal (after the form's)
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(replace).toHaveBeenCalledWith('/mapa');
  });
});

describe('register — errors next to the field', () => {
  it('flags the reserved domain and a password mismatch while typing, without waiting for the submit', async () => {
    render(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'nuevo@uchm.com');
    expect(await screen.findByText(/dominio de correo está reservado/)).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');

    await userEvent.type(screen.getByLabelText('Contraseña'), 'Passw0rd-ok');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'otra-clave');
    expect(await screen.findByText('Las contraseñas no coinciden.')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirmar contraseña')).toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps the server refusal on screen above the button', async () => {
    auth.register.mockRejectedValue(new ApiError(409, 'Ese correo ya está registrado'));
    render(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'n@x.io');
    await userEvent.type(screen.getByLabelText('Nickname'), 'nuevo_user');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Passw0rd-ok');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'Passw0rd-ok');
    await userEvent.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByTestId('register-error')).toHaveTextContent('Ese correo ya está registrado');
  });

  it('the show-password buttons have an accessible name', () => {
    render(<RegisterPage />);
    expect(screen.getByRole('button', { name: 'Mostrar contraseña' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mostrar confirmación de contraseña' })).toBeInTheDocument();
  });
});

describe('Phase 13D — moderador restrictions', () => {
  const base = { id: 'u', email: 'me@x.io', role: 'user', has_password: true, has_recovery_code: true, linked_providers: [] as string[] };

  it('the reserved @uchm.com domain is recognised and refused before reaching the server', async () => {
    expect(isStaffEmail('Ana@UCHM.com')).toBe(true);
    expect(isStaffEmail('ana@uchm.com.evil.io')).toBe(false);
    expect(isStaffEmail('ana@mail.com')).toBe(false);
    render(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'nuevo@uchm.com');
    await userEvent.type(screen.getByLabelText('Nickname'), 'falso_mod');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Passw0rd-ok');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'Passw0rd-ok');
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('reservado'));
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('role helpers: only the moderador loses password change and provider links', () => {
    for (const role of ['user', 'admin']) {
      expect(canChangeOwnPassword({ role })).toBe(true);
      expect(canLinkProviders({ role })).toBe(true);
    }
    expect(canChangeOwnPassword({ role: 'moderador' })).toBe(false);
    expect(canLinkProviders({ role: 'moderador' })).toBe(false);
  });

  it('Settings shows a moderador no password form and no link buttons', async () => {
    useAuth.setState({ user: { ...base, role: 'moderador', linked_providers: [] }, isLoading: false });
    render(<SecuritySection />);
    expect(screen.getByTestId('password-managed')).toBeInTheDocument();
    expect(screen.getByTestId('linked-disabled')).toBeInTheDocument();
    expect(screen.queryByLabelText('contraseña actual')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'vincular' })).not.toBeInTheDocument();
  });

  it('an admin keeps both the password form and the provider links', async () => {
    useAuth.setState({ user: { ...base, role: 'admin' }, isLoading: false });
    render(<SecuritySection />);
    expect(screen.queryByTestId('password-managed')).not.toBeInTheDocument();
    expect((await screen.findAllByRole('link', { name: 'vincular' })).length).toBe(2);
  });
});

describe('forgot-password page', () => {
  const fill = async (code = 'abcd efgh jklm npqr') => {
    await userEvent.type(screen.getByLabelText('Correo de la cuenta'), 'yo@mail.com');
    await userEvent.type(screen.getByLabelText('Código de recuperación'), code);
    await userEvent.type(screen.getByLabelText('Contraseña nueva'), 'NuevaPass-1');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'NuevaPass-1');
  };

  it('shows the server answer as is: one message for every failure', async () => {
    auth.resetPassword.mockRejectedValue(new ApiError(400, GENERIC));
    render(<ForgotPasswordPage />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer contraseña' }));
    expect(await screen.findByTestId('reset-error')).toHaveTextContent(GENERIC);
    expect(replace).not.toHaveBeenCalled();
  });

  it('checks the password locally before calling the server', async () => {
    render(<ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Contraseña nueva'), 'NuevaPass-1');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'otra-distinta');
    expect(screen.getByText('Las contraseñas no coinciden.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Correo de la cuenta'), 'yo@mail.com');
    await userEvent.type(screen.getByLabelText('Código de recuperación'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer contraseña' }));
    expect(auth.resetPassword).not.toHaveBeenCalled();
  });

  it('on success shows the NEW code, then goes to the login', async () => {
    auth.resetPassword.mockResolvedValue({ message: 'ok', recovery_code: 'WXYZ-2345-6789-ABCD' });
    render(<ForgotPasswordPage />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer contraseña' }));
    expect(await screen.findByTestId('recovery-code')).toHaveTextContent('WXYZ-2345-6789-ABCD');
    expect(auth.resetPassword).toHaveBeenCalledWith('yo@mail.com', 'abcd efgh jklm npqr', 'NuevaPass-1');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Ir a iniciar sesión' }));
    expect(replace).toHaveBeenCalledWith('/login');
  });

  it('"no tengo mi código" opens the support report (lost code kind)', async () => {
    render(<ForgotPasswordPage />);
    await userEvent.click(screen.getByTestId('lost-code'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Pedir ayuda para recuperar mi cuenta');
  });
});

describe('settings — security', () => {
  const base = { id: 'u', email: 'me@x.io', role: 'user', has_password: true, has_recovery_code: true, linked_providers: [] as string[] };

  it('changes the password only with the current one and the confirmation', async () => {
    useAuth.setState({ user: base, isLoading: false });
    auth.changePassword.mockResolvedValue({ user: base });
    render(<SecuritySection />);
    await userEvent.type(screen.getByLabelText('contraseña actual'), 'vieja-1234');
    await userEvent.type(screen.getByLabelText('contraseña nueva'), 'nueva-12345');
    await userEvent.type(screen.getByLabelText('repite la contraseña nueva'), 'distinta-1');
    await userEvent.click(screen.getByRole('button', { name: 'cambiar contraseña' }));
    expect(await screen.findByText(/no coinciden/)).toBeInTheDocument();
    expect(auth.changePassword).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText('repite la contraseña nueva'));
    await userEvent.type(screen.getByLabelText('repite la contraseña nueva'), 'nueva-12345');
    await userEvent.click(screen.getByRole('button', { name: 'cambiar contraseña' }));
    expect(await screen.findByText(/Contraseña actualizada/)).toBeInTheDocument();
    expect(auth.changePassword).toHaveBeenCalledWith('vieja-1234', 'nueva-12345');
  });

  it('a wrong current password is reported', async () => {
    useAuth.setState({ user: base, isLoading: false });
    auth.changePassword.mockRejectedValue(new ApiError(400, 'La contraseña actual no es correcta'));
    render(<SecuritySection />);
    await userEvent.type(screen.getByLabelText('contraseña actual'), 'mala-12345');
    await userEvent.type(screen.getByLabelText('contraseña nueva'), 'nueva-12345');
    await userEvent.type(screen.getByLabelText('repite la contraseña nueva'), 'nueva-12345');
    await userEvent.click(screen.getByRole('button', { name: 'cambiar contraseña' }));
    expect(await screen.findByText('La contraseña actual no es correcta')).toBeInTheDocument();
  });

  it('regenerates the recovery code after asking for the password and shows it once', async () => {
    useAuth.setState({ user: base, isLoading: false });
    auth.regenerateRecoveryCode.mockResolvedValue({ recovery_code: 'NEWC-ODE2-3456-789A' });
    auth.me.mockResolvedValue({ ...base });
    render(<SecuritySection />);
    expect(screen.getByRole('button', { name: 'generar un código nuevo' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('tu contraseña'), 'mi-clave-123');
    await userEvent.click(screen.getByRole('button', { name: 'generar un código nuevo' }));
    expect(await screen.findByTestId('recovery-code')).toHaveTextContent('NEWC-ODE2-3456-789A');
    expect(auth.regenerateRecoveryCode).toHaveBeenCalledWith('mi-clave-123');
  });

  it('an administrator gets no recovery-code form; a provider-only account gets no password forms', async () => {
    useAuth.setState({ user: { ...base, role: 'moderador' }, isLoading: false });
    const { unmount } = render(<SecuritySection />);
    expect(screen.getByTestId('recovery-admin')).toBeInTheDocument();
    expect(screen.queryByLabelText('tu contraseña')).not.toBeInTheDocument();
    unmount();
    useAuth.setState({ user: { ...base, has_password: false, has_recovery_code: false }, isLoading: false });
    render(<SecuritySection />);
    expect(screen.queryByRole('button', { name: 'cambiar contraseña' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('tu contraseña')).not.toBeInTheDocument();
  });

  it('links providers through the start route in link mode; a linked one is shown as such', async () => {
    useAuth.setState({ user: { ...base, linked_providers: ['github'] }, isLoading: false });
    render(<SecuritySection />);
    expect(await screen.findByRole('link', { name: 'vincular' })).toHaveAttribute('href', '/api/auth/google/start?link=1');
    expect(screen.getByTestId('linked-github')).toHaveTextContent('vinculada');
  });

  it('reports the result of a link that came back', async () => {
    search = 'link_error=social_link_taken';
    useAuth.setState({ user: base, isLoading: false });
    render(<SecuritySection />);
    expect(await screen.findByText(/ya está vinculada a otro usuario/)).toBeInTheDocument();
  });
});

describe('admin users — delete', () => {
  const u = (over = {}) => ({ id: 'p1', email: 'p@x.io', nickname: 'pepe', role: 'user', is_active: true, created_at: '2026-01-01T00:00:00Z', ...over });

  it('opens its own warning modal naming the consequences, then deletes (no native confirm)', async () => {
    useAuth.setState({ user: { id: 'a', email: 'a@x.io', role: 'admin' }, isLoading: false });
    admin.users.mockResolvedValue([u()]);
    let finish!: () => void;
    admin.deleteUser.mockReturnValue(new Promise((res) => { finish = () => res({ id: 'p1', email: 'p@x.io' }); }));
    const confirm = jest.spyOn(window, 'confirm');
    render(<AdminUsersTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'eliminar pepe' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(confirm).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent('¿Eliminar a pepe?');
    expect(dialog).toHaveTextContent(/TODA su actividad \(retos, notas, comunidad, tickets, recompensas\)\. No se puede deshacer\. Quedará constancia en Auditoría\./);
    expect(admin.deleteUser).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    // While it runs both buttons are disabled: no second request.
    expect(within(dialog).getByRole('button', { name: 'Eliminar' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    expect(admin.deleteUser).toHaveBeenCalledTimes(1);
    expect(admin.deleteUser).toHaveBeenCalledWith('p1');
    finish();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(admin.users).toHaveBeenCalledTimes(2); // the list is reloaded
    confirm.mockRestore();
  });

  it('does nothing when it is cancelled, and offers no delete for admins or yourself', async () => {
    useAuth.setState({ user: { id: 'a', email: 'a@x.io', role: 'admin' }, isLoading: false });
    admin.users.mockResolvedValue([u(), u({ id: 'a', role: 'admin', nickname: 'yo' }), u({ id: 'b', role: 'admin', nickname: 'otro' }), u({ id: 'c', role: 'moderador', nickname: 'modi' })]);
    render(<AdminUsersTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'eliminar pepe' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'eliminar pepe' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(admin.deleteUser).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'eliminar otro' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'eliminar yo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'eliminar modi' })).not.toBeInTheDocument();
  });
});
