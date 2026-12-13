import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CommunityScreen } from '@/components/community/community-screen';
import { CreatePostBox } from '@/components/community/create-post-box';
import { validateImage, validateText, MAX_IMAGE_BYTES, toPost } from '@/components/community/community-model';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, me: jest.fn() },
      community: {
        feed: jest.fn(), topAuthors: jest.fn(), activeAdmins: jest.fn(), presence: jest.fn(),
        createPost: jest.fn(), uploadImage: jest.fn(), likePost: jest.fn(), unlikePost: jest.fn(),
        react: jest.fn(), postForMe: jest.fn(), addComment: jest.fn(),
      },
    },
  };
});

const c = api.community as unknown as Record<string, jest.Mock>;
const me = { id: 'me', email: 'k@k.k', nickname: 'Kreighner', role: 'user' };
const post = (over: Record<string, unknown> = {}) => ({
  id: 'p1', title: 'Hola mundo', content: 'Hola mundo desde la comunidad', likesCount: 3, commentsCount: 0, likedByMe: false,
  reactions: { meh: 1, laugh: 2 }, myReactions: [], hasImage: false,
  author: { id: 'u1', nickname: 'ana', avatar: null, badge: null }, ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: me as never, isLoading: false });
  (api.auth.me as jest.Mock).mockResolvedValue(me);
  c.feed.mockResolvedValue({ items: [] });
  c.topAuthors.mockResolvedValue([]);
  c.activeAdmins.mockResolvedValue([]);
  c.presence.mockResolvedValue({ ok: true });
});

describe('validation helpers', () => {
  it('accepts PNG, JPG and WEBP up to 2 MB and says why anything else is refused', () => {
    expect(validateImage({ name: 'a.png', type: 'image/png', size: 100 })).toBeNull();
    expect(validateImage({ name: 'a.JPEG', type: 'image/jpeg', size: 100 })).toBeNull();
    expect(validateImage({ name: 'a.webp', type: 'image/webp', size: MAX_IMAGE_BYTES })).toBeNull();
    expect(validateImage({ name: 'a.gif', type: 'image/gif', size: 100 })).toMatch(/PNG, JPG o WEBP/);
    expect(validateImage({ name: 'a.svg', type: 'image/svg+xml', size: 100 })).toMatch(/Formato/);
    expect(validateImage({ name: 'evil.png', type: 'text/html', size: 100 })).toMatch(/Formato/);
    expect(validateImage({ name: 'a.png', type: 'image/png', size: MAX_IMAGE_BYTES + 1 })).toMatch(/2 MB/);
  });
  it('limits the text', () => {
    expect(validateText('corto', 10, 1000)).toMatch(/al menos 10/);
    expect(validateText('x'.repeat(1001), 10, 1000)).toMatch(/máximo de 1000/);
    expect(validateText('x'.repeat(1000), 10, 1000)).toBeNull();
  });
  it('maps the API: the author badge only when equipped', () => {
    expect(toPost(post()).badgeId).toBeNull();
    expect(toPost(post({ author: { id: 'u', nickname: 'a', avatar: 'av-1', badge: 'bd-1' } })).badgeId).toBe('bd-1');
  });
});

describe('create-post box', () => {
  it('has a PUBLICAR button, a live counter and blocks short text', async () => {
    const onPublish = jest.fn().mockResolvedValue(undefined);
    render(<CreatePostBox onPublish={onPublish} />);
    expect(screen.getByTestId('post-counter')).toHaveTextContent('0/1000');
    expect(screen.getByRole('button', { name: 'PUBLICAR' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('¿Tienes algo que compartir?'), { target: { value: 'Mi primera publicación' } });
    expect(screen.getByTestId('post-counter')).toHaveTextContent('22/1000');
    fireEvent.click(screen.getByRole('button', { name: 'PUBLICAR' }));
    await waitFor(() => expect(onPublish).toHaveBeenCalledWith('Mi primera publicación', null));
    expect(screen.getByLabelText('¿Tienes algo que compartir?')).toHaveValue('');
  });

  it('caps the textarea at 1000 characters', () => {
    render(<CreatePostBox onPublish={jest.fn()} />);
    expect(screen.getByLabelText('¿Tienes algo que compartir?')).toHaveAttribute('maxlength', '1000');
  });

  it('refuses a wrong file type and an oversized picture with a clear message', () => {
    render(<CreatePostBox onPublish={jest.fn()} />);
    const input = screen.getByTestId('post-image-input');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.gif', { type: 'image/gif' })] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Formato no permitido');
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: MAX_IMAGE_BYTES + 1 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(screen.getByRole('alert')).toHaveTextContent('2 MB');
  });

  it('shows the server error when publishing fails', async () => {
    const onPublish = jest.fn().mockRejectedValue(new Error('Sin permiso'));
    render(<CreatePostBox onPublish={onPublish} />);
    fireEvent.change(screen.getByLabelText('¿Tienes algo que compartir?'), { target: { value: 'Mi primera publicación' } });
    fireEvent.click(screen.getByRole('button', { name: 'PUBLICAR' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin permiso');
  });
});

describe('/comunidad', () => {
  it('without posts shows the empty state and no burned-in data', async () => {
    render(<CommunityScreen />);
    expect(await screen.findByText(/Aún no hay publicaciones/i)).toBeInTheDocument();
    expect(screen.queryByText(/lorem ipsum/i)).toBeNull();
    expect(screen.getByRole('heading', { name: 'MODERADORES ACTIVOS' })).toBeInTheDocument();
    expect(screen.getByText(/No hay moderadores conectados/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'USUARIOS DESTACADOS' })).toBeInTheDocument();
  });

  it('shows real posts with reactions, no share button, and the badge only when the author wears one', async () => {
    c.feed.mockResolvedValue({
      items: [
        post(),
        post({ id: 'p2', content: 'Con insignia puesta', title: 'Con insignia', author: { id: 'u2', nickname: 'beto', avatar: null, badge: 'bd-1' } }),
      ],
    });
    render(<CommunityScreen />);
    const first = (await screen.findByText('Hola mundo desde la comunidad')).closest('article') as HTMLElement;
    expect(within(first).queryByTestId('author-badge')).toBeNull();
    expect(within(first).queryByRole('button', { name: /compartir/i })).toBeNull();
    expect(within(first).getAllByRole('button', { name: /: \d+$/ })).toHaveLength(3);
    const second = screen.getByText('Con insignia puesta').closest('article') as HTMLElement;
    expect(within(second).getByTestId('author-badge')).toHaveAttribute('data-badge', 'bd-1');
  });

  it('a reaction is persisted, shown at once and rolled back on failure', async () => {
    c.feed.mockResolvedValue({ items: [post()] });
    c.react.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error('x'));
    render(<CommunityScreen />);
    const laugh = await screen.findByRole('button', { name: 'Me hace gracia: 2' });
    fireEvent.click(laugh);
    expect(await screen.findByRole('button', { name: 'Me hace gracia: 3' })).toHaveAttribute('aria-pressed', 'true');
    expect(c.react).toHaveBeenCalledWith('p1', 'laugh', true);
    fireEvent.click(screen.getByRole('button', { name: 'Me hace gracia: 3' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Me hace gracia: 3' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('lists the top authors with their post counts and the active admins', async () => {
    c.topAuthors.mockResolvedValue([
      { id: 'a', nickname: 'ana', postsCount: 5, avatar: null, badge: null },
      { id: 'b', nickname: 'beto', postsCount: 1, avatar: null, badge: null },
    ]);
    c.activeAdmins.mockResolvedValue([{ id: 'x', nickname: 'root', avatar: null, badge: null }]);
    render(<CommunityScreen />);
    expect(await screen.findByText('5 posts')).toBeInTheDocument();
    expect(screen.getByText('1 post')).toBeInTheDocument();
    expect(screen.getByText('root')).toBeInTheDocument();
  });

  it('publishes the text and then uploads the picture', async () => {
    c.createPost.mockResolvedValue({ id: 'new' });
    c.uploadImage.mockResolvedValue({ ok: true });
    render(<CommunityScreen />);
    await screen.findByText(/Aún no hay publicaciones/i);
    fireEvent.change(screen.getByLabelText('¿Tienes algo que compartir?'), { target: { value: 'Publicación con foto' } });
    fireEvent.change(screen.getByTestId('post-image-input'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'PUBLICAR' }));
    });
    await waitFor(() => expect(c.uploadImage).toHaveBeenCalledWith('new', expect.any(File)));
    expect(c.createPost).toHaveBeenCalledWith({ content: 'Publicación con foto' });
  });
});
