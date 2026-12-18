/**
 * @jest-environment node
 */
// Quick access (Google / GitHub): the Next.js route handlers between the browser and the backend.
import { NextRequest } from 'next/server';
import { GET as start } from '@/app/api/auth/[provider]/start/route';
import { GET as callback } from '@/app/api/auth/[provider]/callback/route';
import { POST as nickname } from '@/app/api/auth/nickname/route';
import { POST as login } from '@/app/api/auth/login/route';

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as never;
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const req = (url: string, init?: ConstructorParameters<typeof NextRequest>[1]) => new NextRequest(`http://localhost:3000${url}`, init);
const params = (provider: string) => ({ params: Promise.resolve({ provider }) });
const cookies = (res: Response) => res.headers.getSetCookie().join('\n');
const location = (res: Response) => new URL(res.headers.get('location') ?? '', 'http://localhost:3000');

describe('start', () => {
  it('sends the browser to the provider and binds the state to it with HttpOnly cookies', async () => {
    fetchMock.mockResolvedValue(json({ authorize_url: 'https://github.com/login/oauth/authorize?x=1', state: 'st-1' }));
    const res = await start(req('/api/auth/github/start?redirect=/ranking'), params('github'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://github.com/login/oauth/authorize?x=1');
    const c = cookies(res);
    expect(c).toMatch(/ctf_oauth_state=st-1;.*HttpOnly/i);
    expect(c).toMatch(/ctf_oauth_next=%2Franking|ctf_oauth_next=\/ranking/);
    // the backend is asked for the provider, never given any secret
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ provider: 'github' });
  });

  it('refuses an unknown provider without calling the backend', async () => {
    const res = await start(req('/api/auth/evil/start'), params('evil'));
    expect(location(res).pathname).toBe('/login');
    expect(location(res).searchParams.get('error')).toBe('social_unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sanitises an open-redirect target', async () => {
    fetchMock.mockResolvedValue(json({ authorize_url: 'https://accounts.google.com/x', state: 's' }));
    const res = await start(req('/api/auth/google/start?redirect=//evil.com'), params('google'));
    expect(cookies(res)).toMatch(/ctf_oauth_next=%2Fmapa|ctf_oauth_next=\/mapa/);
  });
});

describe('redirects use the host the browser used, never the container hostname', () => {
  // Inside Docker request.url carries the container id; the browser asked for localhost:3000.
  const inDocker = (path: string, headers: Record<string, string> = {}) =>
    new NextRequest(`http://cc84bc628a6f:3000${path}`, { headers: { host: 'localhost:3000', ...headers } });

  it('callback: the nickname step', async () => {
    fetchMock.mockResolvedValue(json({ status: 'needs_nickname', ticket: 'T' }));
    const res = await callback(
      inDocker('/api/auth/google/callback?code=c&state=s', { cookie: 'ctf_oauth_state=s; ctf_oauth_next=%2Fmapa' }),
      params('google'),
    );
    expect(res.headers.get('location')).toBe('http://localhost:3000/auth/nickname?redirect=%2Fmapa');
  });

  it('callback: a signed-in redirect and an error redirect', async () => {
    fetchMock.mockResolvedValue(json({ access_token: 'AT', expires_in: 3600 }));
    const ok = await callback(inDocker('/api/auth/google/callback?code=c&state=s', { cookie: 'ctf_oauth_state=s' }), params('google'));
    expect(ok.headers.get('location')).toBe('http://localhost:3000/mapa');
    const bad = await callback(inDocker('/api/auth/google/callback?error=access_denied'), params('google'));
    expect(bad.headers.get('location')).toBe('http://localhost:3000/login?error=social_cancelled');
  });

  it('start: an unavailable provider', async () => {
    const res = await start(inDocker('/api/auth/nope/start'), params('nope'));
    expect(res.headers.get('location')).toBe('http://localhost:3000/login?error=social_unavailable');
  });

  it('behind a proxy: X-Forwarded-Host / -Proto win', async () => {
    const res = await start(inDocker('/api/auth/nope/start', { 'x-forwarded-host': 'app.example.com', 'x-forwarded-proto': 'https' }), params('nope'));
    expect(res.headers.get('location')).toBe('https://app.example.com/login?error=social_unavailable');
  });

  it('a junk Host is not trusted', async () => {
    const res = await start(inDocker('/api/auth/nope/start', { host: 'evil.com/@x' }), params('nope'));
    expect(res.headers.get('location')).not.toContain('evil.com');
  });
});

describe('callback', () => {
  const withState = (qs: string, state = 'st-1', next = '/mapa') =>
    req(`/api/auth/google/callback?${qs}`, { headers: { cookie: `ctf_oauth_state=${state}; ctf_oauth_next=${encodeURIComponent(next)}` } });

  it('rejects a state that is not the one this browser was given (login CSRF)', async () => {
    const res = await callback(withState('code=c&state=other', 'st-1'), params('google'));
    expect(location(res).searchParams.get('error')).toBe('social_expired');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a callback with no state cookie at all', async () => {
    const res = await callback(req('/api/auth/google/callback?code=c&state=st-1'), params('google'));
    expect(location(res).searchParams.get('error')).toBe('social_expired');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a refusal at the provider', async () => {
    const res = await callback(withState('error=access_denied&state=st-1'), params('google'));
    expect(location(res).searchParams.get('error')).toBe('social_cancelled');
  });

  it('opens the session with HttpOnly cookies and goes where the user was heading', async () => {
    fetchMock.mockResolvedValue(json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, user: { id: 'u', email: 'a@b.c', role: 'user', nickname: 'ana' } }));
    const res = await callback(withState('code=c&state=st-1', 'st-1', '/ranking'), params('google'));
    expect(location(res).pathname).toBe('/ranking');
    const c = cookies(res);
    expect(c).toMatch(/ctf_at=AT;.*HttpOnly/i);
    expect(c).toMatch(/ctf_rt=RT;.*HttpOnly/i);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ provider: 'google', code: 'c', state: 'st-1' });
  });

  it('gives NO session when the account still needs a nickname: only a ticket cookie', async () => {
    fetchMock.mockResolvedValue(json({ status: 'needs_nickname', ticket: 'TICKET' }));
    const res = await callback(withState('code=c&state=st-1', 'st-1', '/eventos'), params('google'));
    expect(location(res).pathname).toBe('/auth/nickname');
    expect(location(res).searchParams.get('redirect')).toBe('/eventos');
    const c = cookies(res);
    expect(c).toMatch(/ctf_nick_ticket=TICKET;.*HttpOnly/i);
    expect(c).not.toMatch(/ctf_at=[^;]/);
    expect(c).not.toMatch(/ctf_rt=[^;]/);
  });

  it.each([
    [409, 'social_unverified'], [403, 'social_suspended'], [429, 'social_rate'], [400, 'social_rejected'], [500, 'social_unavailable'],
  ])('maps a backend %i to ?error=%s', async (status, code) => {
    fetchMock.mockResolvedValue(json({ message: 'x' }, status));
    const res = await callback(withState('code=c&state=st-1'), params('google'));
    expect(location(res).pathname).toBe('/login');
    expect(location(res).searchParams.get('error')).toBe(code);
    // the state is single-use: its cookies are cleared either way
    expect(cookies(res)).toMatch(/ctf_oauth_state=;/);
  });
});

describe('POST /api/auth/nickname', () => {
  const post = (body: unknown, cookie?: string) =>
    nickname(req('/api/auth/nickname', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) } }));

  it('with a ticket cookie: completes through the backend, opens the session and burns the ticket', async () => {
    fetchMock.mockResolvedValue(json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, user: { id: 'u', nickname: 'ana_1' } }));
    const res = await post({ nickname: 'ana_1' }, 'ctf_nick_ticket=TICKET');
    expect(res.status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ticket: 'TICKET', nickname: 'ana_1' });
    const c = cookies(res);
    expect(c).toMatch(/ctf_at=AT;.*HttpOnly/i);
    expect(c).toMatch(/ctf_nick_ticket=;/);
  });

  it('keeps the ticket when the nickname is only taken, so the user can try another', async () => {
    fetchMock.mockResolvedValue(json({ message: 'Ese nickname ya está en uso' }, 409));
    const res = await post({ nickname: 'taken' }, 'ctf_nick_ticket=TICKET');
    expect(res.status).toBe(409);
    expect(cookies(res)).not.toMatch(/ctf_nick_ticket=;/);
  });

  it('burns the ticket when it expired or was already used', async () => {
    fetchMock.mockResolvedValue(json({ message: 'Tu sesión de registro caducó' }, 401));
    const res = await post({ nickname: 'ana_1' }, 'ctf_nick_ticket=OLD');
    expect(res.status).toBe(401);
    expect(cookies(res)).toMatch(/ctf_nick_ticket=;/);
  });

  it('without a ticket nor a session: 401 and no backend call', async () => {
    const res = await post({ nickname: 'ana_1' });
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with an open session (old account already signed in): sets it through PUT /auth/me/nickname', async () => {
    fetchMock.mockResolvedValue(json({ id: 'u', nickname: 'ana_1' }));
    const res = await post({ nickname: 'ana_1' }, 'ctf_at=AT');
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/auth\/me\/nickname$/);
    expect(init.method).toBe('PUT');
    expect(init.headers.Authorization).toBe('Bearer AT');
  });

  it('requires a nickname', async () => {
    const res = await post({}, 'ctf_nick_ticket=T');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/auth/login with an account that has no nickname', () => {
  it('answers needs_nickname with the ticket in an HttpOnly cookie and NO session cookies', async () => {
    fetchMock.mockResolvedValue(json({ status: 'needs_nickname', ticket: 'TICKET' }));
    const res = await login(req('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier: 'a', password: 'b' }), headers: { 'Content-Type': 'application/json' } }));
    expect(await res.json()).toEqual({ status: 'needs_nickname' });
    const c = cookies(res);
    expect(c).toMatch(/ctf_nick_ticket=TICKET;.*HttpOnly/i);
    expect(c).not.toMatch(/ctf_at=[^;]/);
  });
});

describe('Phase 13B — account exists (pre-hijacking) and link from Settings', () => {
  it('callback: 409 "ACCOUNT_EXISTS_PASSWORD:<email>" goes to the login notice with the e-mail and provider', async () => {
    fetchMock.mockResolvedValue(json({ message: 'ACCOUNT_EXISTS_PASSWORD:victima@mail.com' }, 409));
    const res = await callback(req('/api/auth/google/callback?code=c&state=s', { headers: { cookie: 'ctf_oauth_state=s' } }), params('google'));
    const to = location(res);
    expect(to.pathname).toBe('/login');
    expect(to.searchParams.get('error')).toBe('social_account_exists');
    expect(to.searchParams.get('email')).toBe('victima@mail.com');
    expect(to.searchParams.get('provider')).toBe('google');
  });

  it('start in link mode needs the session, asks the backend with it and marks the browser', async () => {
    const noSession = await start(req('/api/auth/github/start?link=1'), params('github'));
    expect(location(noSession).pathname).toBe('/login');
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(json({ authorize_url: 'https://github.com/login/oauth/authorize?x=1', state: 'st-L' }));
    const res = await start(req('/api/auth/github/start?link=1', { headers: { cookie: 'ctf_at=AT' } }), params('github'));
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/auth\/social\/link\/start$/);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer AT');
    expect(cookies(res)).toMatch(/ctf_oauth_link=1/);
  });

  it('callback in link mode comes back to Settings: linked, or the reason it failed', async () => {
    const headers = { cookie: 'ctf_oauth_state=s; ctf_oauth_link=1; ctf_at=AT' };
    fetchMock.mockResolvedValue(json({ status: 'linked', provider: 'github' }));
    const ok = await callback(req('/api/auth/github/callback?code=c&state=s', { headers }), params('github'));
    expect(location(ok).pathname).toBe('/ajustes');
    expect(location(ok).searchParams.get('linked')).toBe('github');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer AT');
    expect(cookies(ok)).not.toMatch(/ctf_at=/); // no session cookie is touched

    fetchMock.mockResolvedValue(json({ message: 'Esa cuenta del proveedor ya está vinculada a otro usuario.' }, 409));
    const taken = await callback(req('/api/auth/github/callback?code=c&state=s', { headers }), params('github'));
    expect(location(taken).pathname).toBe('/ajustes');
    expect(location(taken).searchParams.get('link_error')).toBe('social_link_taken');
  });
});
