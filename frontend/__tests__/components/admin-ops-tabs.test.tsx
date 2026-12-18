import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminView } from '@/components/skill-tree/admin/admin-view';
import { AdminInstancesTab, destroyConfirmText } from '@/components/skill-tree/admin/admin-instances-tab';
import { AdminAuditTab, metadataText } from '@/components/skill-tree/admin/admin-audit-tab';
import { AdminUsersTab, deactivateAdminText } from '@/components/skill-tree/admin/admin-users-tab';
import { AdminTemplatesTab, deleteConfirmText } from '@/components/skill-tree/admin/admin-templates-tab';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      admin: { ...actual.api.admin, instances: jest.fn(), destroyInstance: jest.fn(), auditLogs: jest.fn(), users: jest.fn(), toggleUser: jest.fn(), templates: jest.fn(), deleteTemplate: jest.fn() },
      events: { ...actual.api.events, list: jest.fn() },
    },
  };
});
const admin = api.admin as unknown as Record<string, jest.Mock>;

const inst = {
  id: 'i1', user_id: 'u1', template_id: 't1', vpn_ip: '172.20.1.2', status: 'running', expires_at: '2026-12-14T10:00:00Z',
  user: { email: 'ana@ops.range' }, template: { name: 'SSTI Vault' },
};

beforeEach(() => {
  jest.clearAllMocks();
  admin.instances.mockResolvedValue([inst]);
  admin.auditLogs.mockResolvedValue([]);
  admin.users.mockResolvedValue([]);
  (api.events.list as jest.Mock).mockResolvedValue([]);
});

describe('AdminView tabs', () => {
  it('puts instancias, auditoría, usuarios and soporte before eventos', () => {
    render(<AdminView />);
    const names = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(names.slice(0, 6)).toEqual(['instancias', 'auditoría', 'usuarios', 'soporte', 'eventos', 'retos']);
  });
  it('opens on instancias and switches to auditoría', async () => {
    render(<AdminView />);
    expect(await screen.findByText('SSTI Vault')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'auditoría' }));
    expect(await screen.findByText(/Aún no hay acciones registradas/)).toBeInTheDocument();
  });
});

describe('instancias', () => {
  it('lists the running labs and destroys one after confirming in its own modal', async () => {
    const native = jest.spyOn(window, 'confirm');
    admin.destroyInstance.mockResolvedValue({});
    render(<AdminInstancesTab />);
    await screen.findByText('SSTI Vault');
    expect(screen.getByText(/ana@ops.range · 172.20.1.2/)).toBeInTheDocument();
    admin.instances.mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: 'destruir SSTI Vault' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('El jugador pierde su laboratorio en ejecución.');
    expect(admin.destroyInstance).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Destruir' }));
    expect(native).not.toHaveBeenCalled();
    expect(admin.destroyInstance).toHaveBeenCalledWith('i1');
    expect(await screen.findByText(/No hay instancias activas/)).toBeInTheDocument();
  });
  it('does nothing when the modal is cancelled', async () => {
    render(<AdminInstancesTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'destruir SSTI Vault' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(admin.destroyInstance).not.toHaveBeenCalled();
  });
  it('shows the error when loading or destroying fails', async () => {
    admin.instances.mockRejectedValue(new Error('Forbidden resource'));
    render(<AdminInstancesTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden resource');
  });
  it('names the lab and the player in the confirmation', () => {
    expect(destroyConfirmText(inst)).toContain('SSTI Vault');
    expect(destroyConfirmText(inst)).toContain('ana@ops.range');
  });
});

describe('auditoría', () => {
  it('lists action, user and details', async () => {
    admin.auditLogs.mockResolvedValue([
      { id: 'a1', timestamp: '2026-12-13T10:00:00Z', action: 'template.delete', nickname: '', user: { email: 'root@ops.range' }, metadata: { name: 'X' } },
      { id: 'a2', timestamp: '2026-12-13T09:00:00Z', action: 'template.enable', user_id: 'u9', metadata: null },
    ]);
    render(<AdminAuditTab />);
    expect(await screen.findByText('eliminó un reto')).toBeInTheDocument();
    expect(screen.getByText('root@ops.range')).toBeInTheDocument();
    expect(screen.getByText('{"name":"X"}')).toBeInTheDocument();
    expect(screen.getByText('eliminó un reto')).toBeInTheDocument();
    expect(screen.getByText('u9')).toBeInTheDocument();
  });
  it('marks admin actions with a badge and refused ones as denied', async () => {
    admin.auditLogs.mockResolvedValue([
      { id: 'a1', timestamp: '2026-12-13T10:00:00Z', action: 'admin.event_create', module: 'admin', actor_role: 'admin', status: 201, nickname: 'root', metadata: {} },
      { id: 'a2', timestamp: '2026-12-13T09:00:00Z', action: 'comunidad.like', module: 'comunidad', actor_role: 'user', status: 200, nickname: 'ana', metadata: {} },
      { id: 'a4', timestamp: '2026-12-13T09:30:00Z', action: 'admin.instance_destroy', module: 'admin', actor_role: 'moderador', status: 201, nickname: 'modi', metadata: {} },
      { id: 'a3', timestamp: '2026-12-13T08:00:00Z', action: 'admin.instance_destroy', module: 'admin', actor_role: 'user', status: 403, nickname: 'eve', metadata: {} },
    ]);
    const { container } = render(<AdminAuditTab />);
    await screen.findByText('creó un evento');
    const adminRows = container.querySelectorAll('[data-admin="true"]');
    expect(adminRows).toHaveLength(2);
    expect(adminRows[0]).toHaveTextContent('root');
    expect(adminRows[0]).toHaveTextContent('admin');
    expect(adminRows[1]).toHaveTextContent('modi');
    expect(adminRows[1]).toHaveTextContent('mod');
    expect(screen.getByText('denegado')).toBeInTheDocument();
    expect(screen.getByText('dio me gusta').closest('[data-admin]')).toBeNull();
  });
  it('filters by module and by staff (moderador + admin) only through the API', async () => {
    render(<AdminAuditTab />);
    await screen.findByText(/Aún no hay acciones/);
    await userEvent.click(screen.getByRole('button', { name: 'comunidad' }));
    await waitFor(() => expect(admin.auditLogs).toHaveBeenLastCalledWith({ module: 'comunidad', role: undefined, limit: 200 }));
    await userEvent.click(screen.getByRole('button', { name: 'solo personal' }));
    await waitFor(() => expect(admin.auditLogs).toHaveBeenLastCalledWith({ module: 'comunidad', role: 'staff', limit: 200 }));
  });
  it('shows the error when the log cannot be read', async () => {
    admin.auditLogs.mockRejectedValue(new Error('Forbidden resource'));
    render(<AdminAuditTab />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Forbidden resource'));
  });
  it('metadataText hides empty metadata', () => {
    expect(metadataText(null)).toBe('');
    expect(metadataText({})).toBe('');
    expect(metadataText({ a: 1 })).toBe('{"a":1}');
  });
});

describe('usuarios', () => {
  const u = (over = {}) => ({ id: 'u2', email: 'ana@ops.range', nickname: 'ana', role: 'user', is_active: true, created_at: '2026-01-01T00:00:00Z', ...over });
  const me = { id: 'me', email: 'root@ops.range', nickname: 'root', role: 'admin', is_active: true, created_at: '2026-01-01T00:00:00Z' };
  beforeEach(() => {
    useAuth.setState({ user: me as never });
    admin.users.mockResolvedValue([me, u(), u({ id: 'u3', email: 'bo@ops.range', nickname: '', role: 'admin' })]);
  });

  it('shows the nickname (email below) or the email when there is none', async () => {
    render(<AdminUsersTab />);
    expect(await screen.findByText('ana')).toBeInTheDocument();
    expect(screen.getByText('ana@ops.range')).toBeInTheDocument();
    expect(screen.getByText('bo@ops.range')).toBeInTheDocument();
  });
  it('has no switch on the own account', async () => {
    render(<AdminUsersTab />);
    await screen.findByText('ana');
    expect(screen.getByText('(tú)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /desactivar root/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'desactivar ana' })).toBeInTheDocument();
  });
  it('switches a user off and reloads', async () => {
    admin.toggleUser.mockResolvedValue({});
    render(<AdminUsersTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'desactivar ana' }));
    expect(admin.toggleUser).toHaveBeenCalledWith('u2');
    await waitFor(() => expect(admin.users).toHaveBeenCalledTimes(2));
  });
  it('asks in its own modal before switching a staff account off; cancelling does nothing, confirming switches it off', async () => {
    const native = jest.spyOn(window, 'confirm');
    render(<AdminUsersTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'desactivar bo@ops.range' }));
    let dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('¿Desactivar la cuenta de personal (moderador/administrador) de bo@ops.range?');
    expect(dialog).toHaveTextContent('Perderá el acceso a la plataforma y a este panel.');
    expect(deactivateAdminText({ email: 'bo@ops.range', nickname: '' })).toContain('Perderá el acceso');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(admin.toggleUser).not.toHaveBeenCalled();
    admin.toggleUser.mockResolvedValue({});
    await userEvent.click(screen.getByRole('button', { name: 'desactivar bo@ops.range' }));
    dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desactivar' }));
    expect(admin.toggleUser).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(native).not.toHaveBeenCalled();
  });
  it('shows why a switch was refused and keeps the list', async () => {
    admin.toggleUser.mockRejectedValue(new Error('User not found'));
    render(<AdminUsersTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'desactivar ana' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('User not found');
    expect(screen.getByText('ana')).toBeInTheDocument();
  });
  it('shows the load error instead of loading forever, and retries', async () => {
    admin.users.mockRejectedValueOnce(new Error('Forbidden resource'));
    render(<AdminUsersTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden resource');
    await userEvent.click(screen.getByRole('button', { name: 'actualizar' }));
    expect(await screen.findByText('ana')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('says so when there are no users', async () => {
    admin.users.mockResolvedValue([]);
    render(<AdminUsersTab />);
    expect(await screen.findByText('No hay usuarios.')).toBeInTheDocument();
  });
});

describe('retos — delete', () => {
  const tpl = { id: 't1', name: 'Copia olvidada', author: 'ana', is_active: true, shared: false, flags: [{ id: 'f', points: 10 }] };
  it('asks in its own modal naming the consequences, then deletes; cancelling does nothing', async () => {
    const native = jest.spyOn(window, 'confirm');
    admin.templates.mockResolvedValue([tpl]);
    admin.deleteTemplate.mockResolvedValue({ stopped_instances: 0 });
    render(<AdminTemplatesTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'eliminar Copia olvidada' }));
    let dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('¿Eliminar el reto "Copia olvidada" (de ana)?');
    expect(dialog).toHaveTextContent(/Los puntos que ya ganaron los jugadores se conservan\. No se puede deshacer\./);
    expect(deleteConfirmText({ name: 'Copia olvidada', author: 'ana' })).toContain('No se puede deshacer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(admin.deleteTemplate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'eliminar Copia olvidada' }));
    dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    expect(admin.deleteTemplate).toHaveBeenCalledWith('t1');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(native).not.toHaveBeenCalled();
  });
});
