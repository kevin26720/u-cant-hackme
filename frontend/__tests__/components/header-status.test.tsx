import { act, render, screen } from '@testing-library/react';
import { AppHeader, AppSidebar } from '@/components/skill-tree/app-shell';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useVpnStatus } from '@/lib/vpn-status.store';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      vpn: { ...actual.api.vpn, status: jest.fn() },
      labs: { ...actual.api.labs, crateStatus: jest.fn().mockResolvedValue({ common: 0, special: 0 }) },
      tickets: { ...actual.api.tickets, unread: jest.fn().mockResolvedValue({ count: 0 }) },
      community: { ...actual.api.community, unread: jest.fn().mockResolvedValue({ unread: false }), presence: jest.fn() },
    },
  };
});
const vpnStatus = api.vpn.status as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  useVpnStatus.setState({ status: 'disconnected', tunnelIp: null, serverReachable: true, known: false, failures: 0 });
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
});

const status = () => screen.getByTestId('header-status');

describe('header STATUS reflects what is really going on', () => {
  it('says VPN online when the tunnel is up', async () => {
    useAuth.setState({ user: { id: 'u', role: 'user', nickname: 'ana' } as never });
    vpnStatus.mockResolvedValue({ connected: true, tunnel_ip: '10.8.0.5' });
    render(<AppHeader userInitial="A" />);
    expect(await screen.findByText('vpn online')).toBeInTheDocument();
    expect(status()).toHaveAttribute('role', 'status');
  });

  it('says VPN offline (not a fixed "online") when the tunnel is down', async () => {
    useAuth.setState({ user: { id: 'u', role: 'user', nickname: 'ana' } as never });
    vpnStatus.mockResolvedValue({ connected: false, tunnel_ip: null });
    render(<AppHeader userInitial="A" />);
    expect(await screen.findByText('vpn offline')).toBeInTheDocument();
  });

  it('reports a server that stops answering only after two failed polls in a row', async () => {
    useAuth.setState({ user: { id: 'u', role: 'user', nickname: 'ana' } as never });
    vpnStatus.mockRejectedValue(new Error('down'));
    render(<AppHeader userInitial="A" />);
    await act(async () => {});
    expect(screen.queryByText('servidor sin respuesta')).not.toBeInTheDocument();
    await act(async () => {
      await useVpnStatus.getState().poll();
    });
    expect(await screen.findByText('servidor sin respuesta')).toBeInTheDocument();
  });

  it('says sin red when the browser goes offline', async () => {
    useAuth.setState({ user: null });
    render(<AppHeader userInitial="U" />);
    expect(screen.getByText('online')).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('sin red')).toBeInTheDocument();
  });
});

describe('sidebar navigation semantics', () => {
  it('is a labelled nav and marks only the current page with aria-current', () => {
    useAuth.setState({ user: null });
    render(<AppSidebar active="ranking" isAdmin={false} onNavigate={jest.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ranking/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /eventos/ })).not.toHaveAttribute('aria-current');
  });
});
