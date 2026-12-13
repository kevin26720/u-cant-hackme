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
// Auth goes through the backend: login/register exist, and the client never holds a token
// ─────────────────────────────────────────────────────────────────────────────
describe('api.auth', () => {
  it('exposes login/register/logout but no way to read or set a token', () => {
    expect(api.auth).toHaveProperty('login');
    expect(api.auth).toHaveProperty('register');
    expect(api.auth).not.toHaveProperty('setToken');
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
  it('GETs /api/ranking with default limit 50 and the monthly period', async () => {
    mockFetch([]);

    await api.ranking.get();

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/ranking?limit=50&period=month',
      expect.anything(),
    );
  });

  it('uses custom limit when provided', async () => {
    mockFetch([]);

    await api.ranking.get(10);

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/ranking?limit=10&period=month',
      expect.anything(),
    );
  });

  it('asks for the lifetime ranking with period=all', async () => {
    mockFetch([]);

    await api.ranking.get(5, 'all');

    expect(global.fetch).toHaveBeenCalledWith('/api/ranking?limit=5&period=all', expect.anything());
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
// 401 → the session is gone: clear it, then go to the platform's login screen
// ─────────────────────────────────────────────────────────────────────────────
describe('request() on 401', () => {
  let hrefSets: string[];

  function setLocation(pathname: string, search = '') {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        pathname,
        search,
        set href(v: string) { hrefSets.push(v); },
        get href() { return `http://localhost${pathname}`; },
      },
    });
  }

  beforeEach(() => {
    hrefSets = [];
    setLocation('/mapa');
  });

  it('drops the session cookies and sends the user to /login with the page to come back to', async () => {
    mockFetch({ message: 'Unauthorized' }, 401);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });

    // Without clearing the cookies first, /login would bounce a "signed-in" user back to the app.
    expect((global.fetch as jest.Mock).mock.calls[1][0]).toBe('/api/auth/sign-out');
    expect((global.fetch as jest.Mock).mock.calls[1][1]).toMatchObject({ method: 'POST' });
    expect(hrefSets).toEqual(['/login?redirect=%2Fmapa']);
  });

  it('keeps the query string in the page to come back to', async () => {
    setLocation('/labs', '?tab=2');
    mockFetch({ message: 'Unauthorized' }, 401);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });

    expect(hrefSets).toEqual(['/login?redirect=%2Flabs%3Ftab%3D2']);
  });

  it('a wrong password on the login screen is an error to show, not a session to drop', async () => {
    mockFetch({ message: 'Credenciales inválidas' }, 401);

    await expect(api.auth.login('a@b.com', 'bad')).rejects.toMatchObject({ status: 401, message: 'Credenciales inválidas' });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(hrefSets).toEqual([]);
  });

  it('does not redirect when already on the login screen', async () => {
    setLocation('/login');
    mockFetch({ message: 'Unauthorized' }, 401);

    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });

    expect(hrefSets).toEqual([]);
  });
});
