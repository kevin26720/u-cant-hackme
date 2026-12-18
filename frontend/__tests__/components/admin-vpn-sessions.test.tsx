import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminView } from '@/components/skill-tree/admin/admin-view';
import { AdminVpnSessionsTab, VPN_SESSIONS_REFRESH_MS } from '@/components/skill-tree/admin/admin-vpn-sessions-tab';
import { actionLabel } from '@/components/skill-tree/admin/audit-labels';
import { formatBytes, formatSince } from '@/lib/vpn-sessions';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      admin: { ...actual.api.admin, vpnSessions: jest.fn(), instances: jest.fn(), auditLogs: jest.fn(), users: jest.fn() },
      events: { ...actual.api.events, list: jest.fn() },
    },
  };
});
const admin = api.admin as unknown as Record<string, jest.Mock>;

const session = {
  user_id: 'u1', email: 'ana@ops.range', nickname: 'ana', node: 'cibersistema-openvpn-node2',
  tunnel_ip: '10.8.2.2', bytes_received: 1536, bytes_sent: 3 * 1024 * 1024, connected_since: 0,
};

beforeEach(() => {
  jest.clearAllMocks();
  admin.instances.mockResolvedValue([]);
  admin.auditLogs.mockResolvedValue([]);
  admin.users.mockResolvedValue([]);
  (api.events.list as jest.Mock).mockResolvedValue([]);
});

describe('audit labels (RF-05)', () => {
  it('names the two actions the toggle records', () => {
    expect(actionLabel('admin.user_enable')).toBe('activó un usuario');
    expect(actionLabel('admin.user_disable')).toBe('desactivó un usuario');
  });
});

describe('formatters', () => {
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
  it('formats the time since the connection', () => {
    const now = 1_000_000_000_000;
    const t = now / 1000;
    expect(formatSince(0, now)).toBe('—');
    expect(formatSince(t - 5, now)).toBe('hace 5 s');
    expect(formatSince(t - 180, now)).toBe('hace 3 min');
    expect(formatSince(t - 7500, now)).toBe('hace 2 h 5 min');
  });
});

describe('sesiones vpn tab (RNF-10.1)', () => {
  it('is listed in the admin panel and opens', async () => {
    admin.vpnSessions.mockResolvedValue({ available: true, count: 1, sessions: [session] });
    render(<AdminView />);
    await userEvent.click(screen.getByRole('button', { name: 'sesiones vpn' }));
    expect(await screen.findByText('ana')).toBeInTheDocument();
  });

  it('shows user, node, tunnel IP and traffic', async () => {
    admin.vpnSessions.mockResolvedValue({ available: true, count: 1, sessions: [session] });
    render(<AdminVpnSessionsTab />);
    expect(await screen.findByText('ana')).toBeInTheDocument();
    expect(screen.getByText(/ana@ops.range · cibersistema-openvpn-node2 · 10.8.2.2/)).toBeInTheDocument();
    expect(screen.getByText(/↓ 1.5 KB · ↑ 3.0 MB/)).toBeInTheDocument();
    expect(screen.getByText(/\(1 conectadas\)/)).toBeInTheDocument();
  });

  it('says nobody is connected, as different from the VPN being down', async () => {
    admin.vpnSessions.mockResolvedValue({ available: true, count: 0, sessions: [] });
    const { unmount } = render(<AdminVpnSessionsTab />);
    expect(await screen.findByText(/no hay nadie conectado/)).toBeInTheDocument();
    unmount();
    admin.vpnSessions.mockResolvedValue({ available: false, count: 0, sessions: [] });
    render(<AdminVpnSessionsTab />);
    expect(await screen.findByText(/ningún nodo vpn responde/)).toBeInTheDocument();
    expect(screen.queryByText(/no hay nadie conectado/)).not.toBeInTheDocument();
  });

  it('shows the error when loading fails', async () => {
    admin.vpnSessions.mockRejectedValue(new Error('Forbidden resource'));
    render(<AdminVpnSessionsTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden resource');
  });

  it('asks again every 5 s so the data is never older than 10 s', async () => {
    jest.useFakeTimers();
    try {
      admin.vpnSessions.mockResolvedValue({ available: true, count: 0, sessions: [] });
      render(<AdminVpnSessionsTab />);
      expect(VPN_SESSIONS_REFRESH_MS).toBeLessThanOrEqual(5_000);
      await act(async () => {});
      expect(admin.vpnSessions).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(VPN_SESSIONS_REFRESH_MS); });
      expect(admin.vpnSessions).toHaveBeenCalledTimes(2);
      await act(async () => { jest.advanceTimersByTime(VPN_SESSIONS_REFRESH_MS); });
      expect(admin.vpnSessions).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });
});
