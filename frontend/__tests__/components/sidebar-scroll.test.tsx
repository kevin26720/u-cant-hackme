import { render, screen } from '@testing-library/react';
import { AppSidebar } from '@/components/skill-tree/app-shell';
import { useNotices } from '@/lib/notices.store';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, labs: { crateStatus: jest.fn().mockResolvedValue({ common: 0, special: 0 }) }, tickets: { unread: jest.fn().mockResolvedValue({ count: 0 }) }, community: { unread: jest.fn().mockResolvedValue({ unread: false }) } } };
});

beforeEach(() => useNotices.setState({ chests: 0, ticketReplies: 0, forumUnread: false }));

describe('AppSidebar — vertical scroll on short windows', () => {
  it('the list scrolls vertically, never sideways, and can shrink inside the rail', () => {
    render(<AppSidebar active="retos" isAdmin onNavigate={jest.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(nav).toHaveClass('overflow-y-auto', 'overflow-x-hidden', 'min-h-0', 'sidebar-scroll');
  });

  it('keeps every entry at its size (no shrinking), including AJUSTES and ADMIN for staff', () => {
    render(<AppSidebar active="retos" isAdmin onNavigate={jest.fn()} />);
    const names = ['retos', 'eventos', 'ranking', 'foro', 'recompensas', 'ayuda', 'ajustes', 'admin'];
    for (const n of names) expect(screen.getByRole('button', { name: new RegExp(n) })).toHaveClass('shrink-0');
  });

  it('a player still has no ADMIN entry', () => {
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /admin/ })).toBeNull();
    expect(screen.getByRole('button', { name: /ajustes/ })).toBeInTheDocument();
  });

  it('keeps the active mark and the Foro news badge', () => {
    useNotices.setState({ chests: 0, ticketReplies: 0, forumUnread: true });
    render(<AppSidebar active="ajustes" isAdmin onNavigate={jest.fn()} />);
    expect(screen.getByRole('button', { name: /ajustes/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByLabelText('Hay publicaciones nuevas en el Foro')).toBeInTheDocument();
  });
});
