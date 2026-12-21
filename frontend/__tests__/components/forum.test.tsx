import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CommunityScreen } from '@/components/community/community-screen';
import { toPost, challengeHref } from '@/components/community/community-model';
import { AppSidebar } from '@/components/skill-tree/app-shell';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useNotices } from '@/lib/notices.store';
import { canPublishOfficialPosts } from '@/lib/roles';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, me: jest.fn() },
      labs: { ...actual.api.labs, crateStatus: jest.fn() },
      tickets: { ...actual.api.tickets, unread: jest.fn() },
      community: {
        feed: jest.fn(), topCreators: jest.fn(), activeAdmins: jest.fn(), presence: jest.fn(), unread: jest.fn(), markSeen: jest.fn(),
        createPost: jest.fn(), uploadImage: jest.fn(), likePost: jest.fn(), unlikePost: jest.fn(), react: jest.fn(),
      },
    },
  };
});
const c = api.community as unknown as Record<string, jest.Mock>;
const me = { id: 'me', email: 'k@k.k', nickname: 'Kreighner', role: 'user' };
const base = (over: Record<string, unknown> = {}) => ({
  id: 'p', title: 'T', content: 'cuerpo', likesCount: 0, likedByMe: false, reactions: { meh: 0, laugh: 0 }, myReactions: [],
  hasImage: false, author: { id: 'u1', nickname: 'ana', avatar: null, badge: null }, kind: 'user', ...over,
});
const official = base({ id: 'o1', title: 'Mantenimiento', content: 'Mantenimiento programado', kind: 'official', category: 'news', author: { id: 'a', nickname: 'AdminErick', avatar: null, badge: null } });
const auto = base({
  id: 'a1', title: 'Nuevo reto: SQLi', content: 'Un reto de inyección', kind: 'auto_challenge',
  challenge: { id: 'tpl-9', name: 'SQLi básico', difficulty: 'easy', available: true }, author: { id: 'cr', nickname: 'creadora', avatar: null, badge: null },
});

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: me as never, isLoading: false });
  useNotices.setState({ chests: 0, ticketReplies: 0, forumUnread: false });
  (api.auth.me as jest.Mock).mockResolvedValue(me);
  (api.labs.crateStatus as jest.Mock).mockResolvedValue({ common: 0, special: 0 });
  (api.tickets.unread as jest.Mock).mockResolvedValue({ count: 0 });
  c.feed.mockResolvedValue({ items: [] });
  c.topCreators.mockResolvedValue([]);
  c.activeAdmins.mockResolvedValue([]);
  c.presence.mockResolvedValue({ ok: true });
  c.unread.mockResolvedValue({ unread: false });
  c.markSeen.mockResolvedValue({ ok: true });
});

describe('Foro — who publishes', () => {
  it('only admins publish official posts', () => {
    expect(canPublishOfficialPosts({ role: 'admin' })).toBe(true);
    for (const role of ['moderador', 'user', '', undefined]) expect(canPublishOfficialPosts({ role })).toBe(false);
  });
  it.each([['user', false], ['moderador', false], ['admin', true]] as const)('%s sees the publish box: %s', async (role, shown) => {
    useAuth.setState({ user: { ...me, role } as never, isLoading: false });
    (api.auth.me as jest.Mock).mockResolvedValue({ ...me, role });
    render(<CommunityScreen />);
    await screen.findByText(/Aún no hay publicaciones/i);
    expect(!!screen.queryByRole('region', { name: 'Crear publicación oficial' })).toBe(shown);
    expect(!!screen.queryByRole('button', { name: 'PUBLICAR' })).toBe(shown);
  });
});

describe('Foro — official vs automatic posts', () => {
  it('draws the official post loud, the automatic one quiet, and both keep the reactions', async () => {
    c.feed.mockResolvedValue({ items: [auto, official, base({ id: 'u9', content: 'post libre de siempre' })] });
    render(<CommunityScreen />);
    const off = (await screen.findByText('Mantenimiento programado')).closest('article') as HTMLElement;
    const aut = screen.getByText('Un reto de inyección').closest('article') as HTMLElement;
    const old = screen.getByText('post libre de siempre').closest('article') as HTMLElement;
    expect(off).toHaveAttribute('data-kind', 'official');
    expect(aut).toHaveAttribute('data-kind', 'auto_challenge');
    expect(within(off).getByTestId('post-chip')).toHaveTextContent('OFICIAL');
    expect(within(off).getByTestId('post-chip')).toHaveTextContent('NOTICIA');
    expect(off.style.border).toContain('2px');          // the loud frame
    expect(aut.style.border).toContain('1px');          // the thin one
    expect(old.style.border).toBe('');                   // older free posts keep the plain look
    expect(within(aut).getByTestId('post-chip')).toHaveTextContent('NUEVO RETO');
    for (const card of [off, aut]) expect(within(card).getAllByRole('button', { name: /: \d+$/ })).toHaveLength(3);
  });

  it('the automatic post links to the challenge and credits its creator', async () => {
    c.feed.mockResolvedValue({ items: [auto] });
    render(<CommunityScreen />);
    const block = await screen.findByTestId('challenge-block');
    expect(within(block).getByRole('link', { name: /Ir al reto/ })).toHaveAttribute('href', challengeHref('tpl-9'));
    expect(challengeHref('tpl-9')).toBe('/mapa?reto=tpl-9');
    expect(within(block).getByTestId('challenge-credit')).toHaveTextContent('creado por creadora');
    expect(block).toHaveTextContent('SQLi básico');
  });

  it('a deleted or disabled challenge keeps the post but offers no link', async () => {
    c.feed.mockResolvedValue({ items: [{ ...auto, challenge: { ...auto.challenge, available: false } }] });
    render(<CommunityScreen />);
    const block = await screen.findByTestId('challenge-block');
    expect(within(block).queryByRole('link')).toBeNull();
    expect(block).toHaveTextContent('Ya no está disponible');
  });

  it('maps kind, category and challenge from the API (unknown values fall back to a plain post)', () => {
    expect(toPost(official)).toMatchObject({ kind: 'official', category: 'news' });
    expect(toPost(auto).challenge).toEqual({ id: 'tpl-9', name: 'SQLi básico', difficulty: 'easy', available: true });
    expect(toPost(base({ kind: 'hax', category: 'hax' }))).toMatchObject({ kind: 'user', category: undefined });
  });
});

describe('Foro — no comments (Phase 33)', () => {
  // A post that still carries the numbers and replies of the old Comunidad: none of it may reach the screen.
  const legacy = (over: Record<string, unknown>) => ({ ...over, commentsCount: 3, comments: [{ id: 'k1', content: 'respuesta antigua', author: { nickname: 'zoe' } }] });

  it('no card (official, automatic or plain) has the comments toggle, the list or the send form; the reactions stay', async () => {
    c.feed.mockResolvedValue({ items: [legacy(auto), legacy(official), legacy(base({ id: 'u9', content: 'post libre de siempre' }))] });
    render(<CommunityScreen />);
    await screen.findByText('Mantenimiento programado');
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /comentarios/i })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /comentario/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ENVIAR' })).toBeNull();
    expect(screen.queryByText(/respuesta antigua/)).toBeNull();
    expect(document.body).not.toHaveTextContent(/comentario/i);
    for (const card of cards) expect(within(card).getAllByRole('button', { name: /: \d+$/ })).toHaveLength(3);
  });

  it('reacting still works and never asks the server for comments', async () => {
    c.feed.mockResolvedValue({ items: [official] });
    c.likePost.mockResolvedValue({ liked: true });
    render(<CommunityScreen />);
    const card = (await screen.findByText('Mantenimiento programado')).closest('article') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: /^Me gusta: 0$/ }));
    expect(c.likePost).toHaveBeenCalledWith('o1');
    expect(within(card).getByRole('button', { name: /^Me gusta: 1$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(c).not.toHaveProperty('addComment');
    expect(c).not.toHaveProperty('postForMe');
  });

  it('the post model and the API client no longer know about comments', () => {
    expect(toPost(legacy(official))).not.toHaveProperty('commentsCount');
    expect(Object.keys(api.community)).not.toContain('addComment');
    expect(Object.keys(api.community)).not.toContain('postForMe');
  });
});

describe('Foro — sidebar entry and its red "!"', () => {
  const sidebar = () => render(<AppSidebar active="retos" isAdmin={false} onNavigate={jest.fn()} />);

  it('is called "foro" (not "comunidad")', async () => {
    sidebar();
    expect(await screen.findByRole('button', { name: /foro/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /comunidad/ })).toBeNull();
  });

  it('shows the "!" only while there is something unseen', async () => {
    c.unread.mockResolvedValue({ unread: true });
    sidebar();
    expect(await screen.findByRole('img', { name: 'Hay publicaciones nuevas en el Foro' })).toBeInTheDocument();
    act(() => useNotices.getState().setForumUnread(false));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Hay publicaciones nuevas en el Foro' })).toBeNull());
  });

  it('no "!" when the server says nothing is pending', async () => {
    sidebar();
    await waitFor(() => expect(c.unread).toHaveBeenCalled());
    expect(screen.queryByRole('img', { name: /Foro/ })).toBeNull();
  });

  it('opening the Foro marks it seen and clears the "!"', async () => {
    useNotices.setState({ forumUnread: true });
    render(<CommunityScreen />);
    await waitFor(() => expect(c.markSeen).toHaveBeenCalled());
    expect(useNotices.getState().forumUnread).toBe(false);
  });
});
