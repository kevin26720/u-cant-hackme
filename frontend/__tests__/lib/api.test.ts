import Cookies from 'js-cookie';
import { api, ApiError } from '@/lib/api';

// ─── Mocks ────────────────────────────────────────────────────────────────────
jest.mock('js-cookie', () => ({
  get: jest.fn(),
  set: jest.fn(),
  remove: jest.fn(),
}));
const mockCookies = Cookies as jest.Mocked<typeof Cookies>;

// Helper: mock a fetch response
function mockFetch(body: unknown, status = 200) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCookies.get.mockReturnValue(undefined);
});

// ─────────────────────────────────────────────────────────────────────────────
// ApiError
// ─────────────────────────────────────────────────────────────────────────────
describe('ApiError', () => {
  it('is an instance of Error', () => {
    const err = new ApiError(401, 'Unauthorized');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ApiError);
  });

  it('stores status and message', () => {
    const err = new ApiError(403, 'Forbidden');
    expect(err.status).toBe(403);
    expect(err.message).toBe('Forbidden');
  });

  it('can be caught as a generic Error', () => {
    const fn = () => { throw new ApiError(500, 'Server Error'); };
    expect(fn).toThrow(Error);
    expect(fn).toThrow('Server Error');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.auth.login
// ─────────────────────────────────────────────────────────────────────────────
describe('api.auth.login()', () => {
  it('POSTs to /api/auth/login with email and password', async () => {
    mockFetch({ access_token: 'tok', user: { id: '1', email: 'a@b.com', role: 'user' } });

    await api.auth.login('a@b.com', 'secret');

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.com', password: 'secret' }),
      }),
    );
  });

  it('returns access_token and user on 200', async () => {
    const payload = { access_token: 'jwt-xyz', user: { id: '1', email: 'a@b.com', role: 'user' } };
    mockFetch(payload);

    const result = await api.auth.login('a@b.com', 'secret');
    expect(result).toEqual(payload);
  });

  it('throws ApiError with status 401 on bad credentials', async () => {
    mockFetch({ message: 'Invalid credentials' }, 401);

    await expect(api.auth.login('a@b.com', 'wrong')).rejects.toMatchObject({
      status: 401,
      message: 'Invalid credentials',
    });
  });

  it('attaches Bearer token header when cookie exists', async () => {
    mockFetch({ access_token: 'tok', user: { id: '1', email: 'a@b.com', role: 'user' } });
    mockCookies.get.mockReturnValue('stored-token');

    await api.auth.login('a@b.com', 'secret');

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer stored-token',
        }),
      }),
    );
  });

  it('does NOT include Authorization header when no cookie', async () => {
    mockFetch({ access_token: 'tok', user: { id: '1', email: 'a@b.com', role: 'user' } });
    mockCookies.get.mockReturnValue(undefined);

    await api.auth.login('a@b.com', 'secret');

    const callHeaders = (global.fetch as jest.Mock).mock.calls[0][1].headers;
    expect(callHeaders).not.toHaveProperty('Authorization');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.auth.register
// ─────────────────────────────────────────────────────────────────────────────
describe('api.auth.register()', () => {
  it('POSTs to /api/auth/register', async () => {
    mockFetch({ message: 'Registration successful' });

    await api.auth.register('new@user.com', 'password123');

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/register',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'new@user.com', password: 'password123' }),
      }),
    );
  });

  it('throws ApiError 409 on duplicate email', async () => {
    mockFetch({ message: 'Email already registered' }, 409);

    await expect(api.auth.register('dup@user.com', 'pwd')).rejects.toMatchObject({
      status: 409,
      message: 'Email already registered',
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.auth.me
// ─────────────────────────────────────────────────────────────────────────────
describe('api.auth.me()', () => {
  it('GETs /api/auth/me with auth header', async () => {
    mockFetch({ id: '1', email: 'a@b.com', role: 'user' });
    mockCookies.get.mockReturnValue('my-token');

    await api.auth.me();

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/me',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer my-token',
        }),
      }),
    );
  });

  it('throws ApiError 401 when token is invalid', async () => {
    mockFetch({ message: 'Unauthorized' }, 401);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.flags.submit
// ─────────────────────────────────────────────────────────────────────────────
describe('api.flags.submit()', () => {
  it('POSTs flag and templateId', async () => {
    mockFetch({ message: 'Correct flag!', points: 100 });
    mockCookies.get.mockReturnValue('token123');

    await api.flags.submit('tmpl-1', 'CTF{test_flag}');

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/flags/submit',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ templateId: 'tmpl-1', flag: 'CTF{test_flag}' }),
      }),
    );
  });

  it('returns message and points on correct flag', async () => {
    mockFetch({ message: 'Correct flag!', points: 100 });
    mockCookies.get.mockReturnValue('token123');

    const result = await api.flags.submit('tmpl-1', 'CTF{test}');
    expect(result).toEqual({ message: 'Correct flag!', points: 100 });
  });

  it('throws ApiError 400 on incorrect flag', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);
    mockCookies.get.mockReturnValue('token123');

    await expect(api.flags.submit('tmpl-1', 'CTF{wrong}')).rejects.toMatchObject({
      status: 400,
      message: 'Incorrect flag',
    });
  });

  it('throws ApiError 400 on duplicate flag submission', async () => {
    mockFetch({ message: 'Flag already submitted' }, 400);
    mockCookies.get.mockReturnValue('token123');

    await expect(api.flags.submit('tmpl-1', 'CTF{ok}')).rejects.toMatchObject({
      status: 400,
      message: 'Flag already submitted',
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.labs.start
// ─────────────────────────────────────────────────────────────────────────────
describe('api.labs.start()', () => {
  it('POSTs with templateId', async () => {
    mockFetch({ id: 'inst-1', status: 'running', vpn_ip: '10.8.0.5' });
    mockCookies.get.mockReturnValue('token123');

    await api.labs.start('tmpl-abc');

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/labs/start',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ templateId: 'tmpl-abc' }),
      }),
    );
  });

  it('throws ApiError 400 when lab already running', async () => {
    mockFetch({ message: 'You already have a running lab.' }, 400);
    mockCookies.get.mockReturnValue('token123');

    await expect(api.labs.start('tmpl-abc')).rejects.toMatchObject({ status: 400 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.labs.stop
// ─────────────────────────────────────────────────────────────────────────────
describe('api.labs.stop()', () => {
  it('POSTs to /api/labs/stop/:id', async () => {
    mockFetch({ status: 'stopped' });
    mockCookies.get.mockReturnValue('token123');

    await api.labs.stop('inst-123');

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/labs/stop/inst-123',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.ranking.get
// ─────────────────────────────────────────────────────────────────────────────
describe('api.ranking.get()', () => {
  it('GETs /api/ranking with default limit 50', async () => {
    mockFetch([]);

    await api.ranking.get();

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/ranking?limit=50',
      expect.anything(),
    );
  });

  it('uses custom limit when provided', async () => {
    mockFetch([]);

    await api.ranking.get(10);

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/ranking?limit=10',
      expect.anything(),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Error body fallback
// ─────────────────────────────────────────────────────────────────────────────
describe('request() error body fallback', () => {
  it('uses generic message when response body is not JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: jest.fn().mockRejectedValue(new Error('not json')),
    } as unknown as Response);

    await expect(api.auth.me()).rejects.toMatchObject({
      status: 500,
      message: 'Request failed',
    });
  });
});
