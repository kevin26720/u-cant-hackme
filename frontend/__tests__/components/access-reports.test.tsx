import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from '@/app/(auth)/login/page';
import { AccessReportModal } from '@/components/support/access-report-modal';
import { AccessReportsScreen } from '@/components/admin-access/access-reports-screen';
import { AdminView } from '@/components/skill-tree/admin/admin-view';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canViewLoginReports, isStaff } from '@/lib/roles';
import { toPayload, validateAccessReport, type AccessReport, type AccessReportInput } from '@/lib/access-reports';

const replace = jest.fn();
let search = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));
// The shell around the screen (header, sidebar, polling) is not what is tested here.
jest.mock('@/components/skill-tree/app-shell', () => ({
  FIGMA: { accent: '#9BE801', base: '#0C1222', panel: '#222B42', edge: '#2A3350', muted: '#686B76', gold: '#C9A227' },
  AppHeader: () => <div />,
  AppSidebar: () => <div />,
  useShellNavigate: () => jest.fn(),
  useShellUser: () => ({ isAdmin: true, userInitial: 'A' }),
}));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, socialProviders: jest.fn(), reportAccessProblem: jest.fn() },
      admin: { ...actual.api.admin, instances: jest.fn(), accessReports: { list: jest.fn(), update: jest.fn() } },
      events: { ...actual.api.events, list: jest.fn() },
    },
  };
});
const auth = api.auth as unknown as Record<string, jest.Mock>;
const reports = api.admin.accessReports as unknown as Record<string, jest.Mock>;

const row = (over: Partial<AccessReport> = {}): AccessReport => ({
  id: 'r1', kind: 'linked_account_email', affected_email: 'victima@mail.com', provider: 'google',
  description: 'Yo no creé esa cuenta con mi correo.', contact_email: 'otro@mail.com', contact_phone: '+593 99 123 4567',
  status: 'pending', admin_note: null, reviewed_by: null, reviewed_at: null, created_at: '2026-12-14T15:30:00Z', ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  auth.socialProviders.mockResolvedValue({ providers: ['google', 'github'] });
  useAuth.setState({ user: null, isLoading: false });
});

describe('access report model', () => {
  const ok: AccessReportInput = {
    kind: 'linked_account_email', affectedEmail: 'a@b.io', provider: 'github',
    description: 'No creé esa cuenta, ayuda.', contactEmail: '', contactPhone: '+593 99 123 4567',
  };
  it('accepts a phone alone, an e-mail alone, or both', () => {
    expect(validateAccessReport(ok)).toEqual({});
    expect(validateAccessReport({ ...ok, contactPhone: '', contactEmail: 'c@d.io' })).toEqual({});
  });
  it('needs a contact, a real description and valid formats', () => {
    expect(validateAccessReport({ ...ok, contactPhone: '' }).contact).toBeTruthy();
    expect(validateAccessReport({ ...ok, description: 'corto' }).description).toBeTruthy();
    expect(validateAccessReport({ ...ok, affectedEmail: 'nope' }).affectedEmail).toBeTruthy();
    expect(validateAccessReport({ ...ok, contactPhone: 'abc' }).contactPhone).toBeTruthy();
    expect(validateAccessReport({ ...ok, contactEmail: 'x', contactPhone: '' }).contactEmail).toBeTruthy();
  });
  it('builds the backend payload with its own names, trimmed, without empty contacts', () => {
    expect(toPayload({ ...ok, affectedEmail: ' a@b.io ', contactPhone: '', contactEmail: 'c@d.io' })).toEqual({
      kind: 'linked_account_email', affected_email: 'a@b.io', provider: 'github',
      description: 'No creé esa cuenta, ayuda.', contact_email: 'c@d.io',
    });
  });
});

describe('«Contáctanos» (kind contact)', () => {
  const contact: AccessReportInput = { kind: 'contact', affectedEmail: '', description: 'Quiero saber cómo participar.', contactEmail: 'yo@mail.com', contactPhone: '' };
  it('asks for no account; the e-mail is required and the phone is optional', () => {
    expect(validateAccessReport(contact)).toEqual({});
    expect(validateAccessReport({ ...contact, contactPhone: '+593 99 123 4567' })).toEqual({});
    expect(validateAccessReport({ ...contact, contactEmail: '' }).contactEmail).toBeTruthy();
    expect(validateAccessReport({ ...contact, contactEmail: 'x' }).contactEmail).toBeTruthy();
    expect(validateAccessReport({ ...contact, description: 'corto' }).description).toBeTruthy();
    expect(validateAccessReport({ ...contact, contactPhone: 'abc' }).contactPhone).toBeTruthy();
  });
  it('sends the payload without an affected e-mail', () => {
    expect(toPayload(contact)).toEqual({ kind: 'contact', description: 'Quiero saber cómo participar.', contact_email: 'yo@mail.com' });
  });
  it('the dialog has no account field, validates, sends and confirms', async () => {
    auth.reportAccessProblem.mockResolvedValue({ id: 'x', message: 'Recibimos tu reporte.' });
    const onClose = jest.fn();
    render(<AccessReportModal kind="contact" onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Contáctanos' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Correo de la cuenta')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));
    expect(await screen.findByText(/Escribe un correo para que podamos responderte/)).toBeInTheDocument();
    expect(auth.reportAccessProblem).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/Correo de contacto/), 'yo@mail.com');
    await userEvent.type(screen.getByLabelText('Motivo de tu mensaje'), 'No puedo ver los eventos de esta semana.');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));
    expect(await screen.findByText(/Recibimos tu mensaje/)).toBeInTheDocument();
    expect(auth.reportAccessProblem).toHaveBeenCalledWith({
      kind: 'contact', description: 'No puedo ver los eventos de esta semana.', contact_email: 'yo@mail.com',
    });
    await userEvent.click(screen.getAllByRole('button', { name: 'Cerrar' }).at(-1)!);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('roles', () => {
  it('only admins (not moderadores) may open the login reports; moderador and admin are staff', () => {
    expect(canViewLoginReports({ role: 'admin' })).toBe(true);
    expect(isStaff({ role: 'moderador' })).toBe(true);
    expect(isStaff({ role: 'admin' })).toBe(true);
    expect(isStaff({ role: 'user' })).toBe(false);
    expect(isStaff(null)).toBe(false);
    for (const role of ['user', 'moderador', 'moderator', '', undefined, null]) expect(canViewLoginReports({ role })).toBe(false);
    expect(canViewLoginReports(null)).toBe(false);
  });
});

describe('AccessReportModal', () => {
  it('shows the affected e-mail locked, validates and sends the typed payload', async () => {
    auth.reportAccessProblem.mockResolvedValue({ id: 'x', message: 'Recibimos tu reporte.' });
    render(<AccessReportModal kind="linked_account_email" affectedEmail="afectada@mail.com" provider="google" onClose={jest.fn()} />);
    expect(screen.getByLabelText('Correo de la cuenta')).toHaveAttribute('readonly');

    await userEvent.click(screen.getByRole('button', { name: 'Enviar a soporte' }));
    expect(await screen.findByText(/Cuéntanos un poco más/)).toBeInTheDocument();
    expect(screen.getByText(/al menos un correo o un teléfono/i)).toBeInTheDocument();
    expect(auth.reportAccessProblem).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Cuéntanos qué pasó'), 'Yo no creé esa cuenta con mi correo.');
    await userEvent.type(screen.getByLabelText('Teléfono de contacto'), '+593 99 123 4567');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a soporte' }));
    await screen.findByText('Recibimos tu reporte.');
    expect(auth.reportAccessProblem).toHaveBeenCalledWith({
      kind: 'linked_account_email', affected_email: 'afectada@mail.com', provider: 'google',
      description: 'Yo no creé esa cuenta con mi correo.', contact_phone: '+593 99 123 4567',
    });
  });

  it('lets the person type the e-mail when the opener does not know it, and shows server refusals', async () => {
    auth.reportAccessProblem.mockRejectedValue(new ApiError(429, 'Ya enviaste varios reportes.'));
    render(<AccessReportModal kind="lost_recovery_code" onClose={jest.fn()} />);
    const email = screen.getByLabelText('Correo de la cuenta');
    expect(email).not.toHaveAttribute('readonly');
    await userEvent.type(email, 'yo@mail.com');
    await userEvent.type(screen.getByLabelText('Cuéntanos qué pasó'), 'Perdí mi código de recuperación.');
    await userEvent.type(screen.getByLabelText('Correo de contacto'), 'otro@mail.com');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar a soporte' }));
    expect(await screen.findByText('Ya enviaste varios reportes.')).toBeInTheDocument();
    expect(auth.reportAccessProblem.mock.calls[0][0]).toMatchObject({ kind: 'lost_recovery_code', affected_email: 'yo@mail.com' });
  });
});

describe('login — an account with this e-mail already exists', () => {
  it('explains, offers the support link and opens the modal with the e-mail and provider', async () => {
    search = 'error=social_account_exists&provider=google&email=afectada%40mail.com';
    render(<LoginPage />);
    const notice = await screen.findByTestId('account-exists-notice');
    expect(notice).toHaveTextContent('afectada@mail.com');
    expect(notice).toHaveTextContent(/Ajustes/);
    expect(screen.getByLabelText('Email o usuario')).toHaveValue('afectada@mail.com');

    await userEvent.click(screen.getByTestId('account-exists-support'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('¿No creaste tú una cuenta con este correo?');
    expect(screen.getByLabelText('Correo de la cuenta')).toHaveValue('afectada@mail.com');
  });

  it('does not show the notice without the e-mail', () => {
    search = 'error=social_account_exists';
    render(<LoginPage />);
    expect(screen.queryByTestId('account-exists-notice')).not.toBeInTheDocument();
  });
});

describe('AccessReportsScreen (administrators only)', () => {
  it('shows nothing, loads nothing and sends a non-admin back to the map', async () => {
    useAuth.setState({ user: { id: 'u', email: 'u@x.io', role: 'user' }, isLoading: false });
    const { container } = render(<AccessReportsScreen />);
    expect(container).toBeEmptyDOMElement();
    expect(reports.list).not.toHaveBeenCalled();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/mapa'));
  });

  it('shows nothing while the profile is still loading', () => {
    useAuth.setState({ user: null, isLoading: true });
    const { container } = render(<AccessReportsScreen />);
    expect(container).toBeEmptyDOMElement();
    expect(replace).not.toHaveBeenCalled();
    expect(reports.list).not.toHaveBeenCalled();
  });

  it('a moderador gets nothing and is sent back to the map', async () => {
    useAuth.setState({ user: { id: 'm', email: 'm@x.io', role: 'moderador' }, isLoading: false });
    const { container } = render(<AccessReportsScreen />);
    expect(container).toBeEmptyDOMElement();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/mapa'));
    expect(reports.list).not.toHaveBeenCalled();
  });

  it('lists the reports with all their data and marks one as resolved with a note', async () => {
    useAuth.setState({ user: { id: 'a', email: 'adminErick@uchm.com', role: 'admin' }, isLoading: false });
    reports.list.mockResolvedValue({ pending: 1, items: [row()] });
    reports.update.mockResolvedValue(row({ status: 'resolved' }));
    render(<AccessReportsScreen />);

    const card = await screen.findByTestId('access-report');
    expect(card).toHaveTextContent('victima@mail.com');
    expect(card).toHaveTextContent('otro@mail.com');
    expect(card).toHaveTextContent('+593 99 123 4567');
    expect(card).toHaveTextContent('Yo no creé esa cuenta');
    expect(card).toHaveTextContent('Pendiente');
    expect(screen.getByTestId('pending-count')).toHaveTextContent('1 pendiente');
    expect(reports.list).toHaveBeenCalledWith('pending');

    await userEvent.type(screen.getByLabelText('nota interna'), 'Hablé con la persona.');
    await userEvent.click(screen.getByRole('button', { name: 'marcar resuelto' }));
    expect(reports.update).toHaveBeenCalledWith('r1', 'resolved', 'Hablé con la persona.');
  });

  it('tells a contact message from an access report: badge, no affected account, and a filter by type', async () => {
    useAuth.setState({ user: { id: 'a', email: 'adminErick@uchm.com', role: 'admin' }, isLoading: false });
    reports.list.mockResolvedValue({
      pending: 2,
      items: [
        row(),
        row({ id: 'c1', kind: 'contact', affected_email: 'yo@mail.com', provider: null, contact_email: 'yo@mail.com', contact_phone: null, description: 'Una consulta general.' }),
      ],
    });
    render(<AccessReportsScreen />);
    expect(await screen.findByText('REPORTES DE ACCESO/CONTACTO')).toBeInTheDocument();
    const cards = await screen.findAllByTestId('access-report');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('correo afectado');
    expect(within(cards[0]).getByTestId('report-type')).toHaveTextContent('acceso');
    expect(within(cards[1]).getByTestId('report-type')).toHaveTextContent('contacto');
    expect(cards[1]).toHaveTextContent('Contacto');
    expect(cards[1]).not.toHaveTextContent('correo afectado');
    expect(cards[1]).toHaveTextContent('Una consulta general.');

    await userEvent.click(screen.getByRole('button', { name: 'Contacto' }));
    expect(screen.getAllByTestId('access-report')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Acceso' }));
    expect(screen.getAllByTestId('access-report')[0]).toHaveTextContent('victima@mail.com');
  });

  it('changes the filter and says so when there is nothing', async () => {
    useAuth.setState({ user: { id: 'a', email: 'adminErick@uchm.com', role: 'admin' }, isLoading: false });
    reports.list.mockResolvedValue({ pending: 0, items: [] });
    render(<AccessReportsScreen />);
    await screen.findByText(/No hay reportes/);
    await userEvent.click(screen.getByRole('tab', { name: 'Todos' }));
    await waitFor(() => expect(reports.list).toHaveBeenLastCalledWith(undefined));
  });
});

describe('admin panel link', () => {
  it('is shown to admins only, never to moderadores or players', () => {
    (api.admin.instances as jest.Mock).mockResolvedValue([]);
    (api.events.list as jest.Mock).mockResolvedValue([]);
    useAuth.setState({ user: { id: 'u', email: 'u@x.io', role: 'user' }, isLoading: false });
    const { unmount } = render(<AdminView />);
    expect(screen.queryByTestId('admin-access-link')).not.toBeInTheDocument();
    unmount();
    useAuth.setState({ user: { id: 'm', email: 'm@x.io', role: 'moderador' }, isLoading: false });
    const mod = render(<AdminView />);
    expect(screen.queryByTestId('admin-access-link')).not.toBeInTheDocument();
    mod.unmount();
    useAuth.setState({ user: { id: 'a', email: 'a@x.io', role: 'admin' }, isLoading: false });
    render(<AdminView />);
    expect(screen.getByTestId('admin-access-link')).toHaveAttribute('href', '/admin/accesos');
  });
});
