import { api, ApiError } from '@/lib/api';

// ─── Mocks ────────────────────────────────────────────────────────────────────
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
// Auth is delegated to Logto: no login/register calls, no client-side token
// ─────────────────────────────────────────────────────────────────────────────
describe('api.auth', () => {
  it('no longer exposes login/register (handled by Logto)', () => {
    expect(api.auth).not.toHaveProperty('login');
    expect(api.auth).not.toHaveProperty('register');
  });

  it('GETs /api/auth/me', async () => {
    mockFetch({ id: '1', email: 'a@b.com', role: 'user' });

    const me = await api.auth.me();

    expect(me).toEqual({ id: '1', email: 'a@b.com', role: 'user' });
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/me', expect.anything());
  });

  it('never sets an Authorization header — the server proxy adds it from the HttpOnly session', async () => {
    mockFetch({ id: '1', email: 'a@b.com', role: 'user' });

    await api.auth.me();

    const callHeaders = (global.fetch as jest.Mock).mock.calls[0][1].headers;
    expect(callHeaders).not.toHaveProperty('Authorization');
  });

  it('throws ApiError 401 when the session is invalid', async () => {
    mockFetch({ message: 'Unauthorized' }, 401);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });
  });

  it('GETs the socket token from /api/auth/token', async () => {
    mockFetch({ token: 'short-lived' });

    await expect(api.auth.socketToken()).resolves.toBe('short-lived');
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/token', expect.anything());
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.flags.submit
// ─────────────────────────────────────────────────────────────────────────────
describe('api.flags.submit()', () => {
  it('POSTs flag and templateId', async () => {
    mockFetch({ message: 'Correct flag!', points: 100 });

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

    const result = await api.flags.submit('tmpl-1', 'CTF{test}');
    expect(result).toEqual({ message: 'Correct flag!', points: 100 });
  });

  it('throws ApiError 400 on incorrect flag', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);

    await expect(api.flags.submit('tmpl-1', 'CTF{wrong}')).rejects.toMatchObject({
      status: 400,
      message: 'Incorrect flag',
    });
  });

  it('throws ApiError 400 on duplicate flag submission', async () => {
    mockFetch({ message: 'Flag already submitted' }, 400);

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

    await expect(api.labs.start('tmpl-abc')).rejects.toMatchObject({ status: 400 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// api.labs.stop
// ─────────────────────────────────────────────────────────────────────────────
describe('api.labs.stop()', () => {
  it('POSTs to /api/labs/stop/:id', async () => {
    mockFetch({ status: 'stopped' });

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

// ─────────────────────────────────────────────────────────────────────────────
// 401 loop breaker
// ─────────────────────────────────────────────────────────────────────────────
describe('request() 401 loop breaker', () => {
  const KEY = 'auth:last-signin-redirect';
  let hrefSets: string[];

  beforeEach(() => {
    sessionStorage.clear();
    hrefSets = [];
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        pathname: '/mapa',
        search: '',
        set href(v: string) { hrefSets.push(v); },
        get href() { return 'http://localhost/mapa'; },
      },
    });
  });

  it('first 401 redirects to Logto sign-in and records the attempt', async () => {
    mockFetch({ message: 'Unauthorized' }, 401);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });

    expect(hrefSets).toEqual(['/api/auth/sign-in?redirect=%2Fmapa']);
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
  });

  it('a second 401 right after does NOT redirect again and raises the blocked event', async () => {
    mockFetch({ message: 'Unauthorized' }, 401);
    sessionStorage.setItem(KEY, String(Date.now()));
    const onBlocked = jest.fn();
    window.addEventListener('auth:blocked', onBlocked);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401, details: { authLoop: true } });

    window.removeEventListener('auth:blocked', onBlocked);
    expect(hrefSets).toEqual([]);
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('an old attempt (outside the window) redirects again', async () => {
    mockFetch({ message: 'Unauthorized' }, 401);
    sessionStorage.setItem(KEY, String(Date.now() - 10 * 60 * 1000));

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });

    expect(hrefSets).toHaveLength(1);
  });

  it('a successful request re-arms the breaker', async () => {
    sessionStorage.setItem(KEY, String(Date.now()));
    mockFetch({ id: '1', email: 'a@b.com', role: 'user' });

    await api.auth.me();

    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});
