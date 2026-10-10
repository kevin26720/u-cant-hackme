import { Injectable, Logger, UnauthorizedException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import * as http from 'http';

const MANAGEMENT_API_RESOURCE = 'https://default.logto.app/api';

interface M2mToken {
  token: string;
  expiresAt: number;
}

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Node's global `fetch` (undici) resolves the `logto` service-name to
 *  loopback instead of its real container IP on this Docker network — a
 *  reproducible bug specific to undici's own resolver here, not to Node's
 *  `dns`/`http` modules (confirmed: `dns.lookup`/`http.get` reach it fine).
 *  Routing every Logto call through core `http` instead sidesteps it.
 *
 *  Separately: Logto itself is configured with ENDPOINT/ADMIN_ENDPOINT set
 *  to `localhost:3001`/`3002` (so the one-time admin Console setup works
 *  from the host browser) — its OIDC provider validates the incoming
 *  `Host` header against that, and rejects anything else as "invalid
 *  client" even for the *same* app on the *same* request path. Requests
 *  from inside the Docker network naturally carry `Host: logto:300x`
 *  (from the hostname we connect through), so `hostHeader` lets each call
 *  site override just that header while still connecting via the real
 *  internal hostname. */
function httpRequest(
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string; hostHeader?: string } = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = http.request(
      {
        method,
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        headers: {
          ...opts.headers,
          ...(opts.body ? { 'Content-Length': Buffer.byteLength(opts.body) } : {}),
          ...(opts.hostHeader ? { Host: opts.hostHeader } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        );
      },
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

function basicAuth(id: string, secret: string): string {
  return `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
}

/** Accumulates cookies across every hop of the interaction — Logto's own
 *  `_interaction*` cookies come from the first request, but the underlying
 *  oidc-provider sets its *own* session cookie only once we hit its
 *  `/oidc/auth/:id` resume endpoint, and consent needs both together. A
 *  one-shot snapshot from step 1 alone isn't enough past that point. */
class CookieJar {
  private readonly values = new Map<string, string>();

  absorb(res: HttpResult): void {
    for (const raw of res.headers['set-cookie'] ?? []) {
      const [pair] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      this.values.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }

  header(): string {
    return [...this.values.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

/**
 * Talks to a self-hosted Logto instance so it — not bcrypt — is the source
 * of truth for credentials. Two separate flows:
 *
 *  - createUser: a plain Management API call (needs an M2M token, obtained
 *    from Logto's *admin* tenant — self-hosted Logto keeps its own console
 *    machinery on a separate "admin" tenant from the app's "default" one,
 *    each with its own OIDC issuer, even though both live in one container).
 *
 *  - verifyCredentials: Logto has no "check this password" Management API
 *    call by design — the only way to verify a password is to actually run
 *    the OIDC authorization-code + PKCE dance, driving Logto's low-level
 *    Interaction API ourselves instead of redirecting the browser to
 *    Logto's own hosted sign-in page. That's what "headless" means here:
 *    our own login form stays the only UI the user ever sees, but the
 *    credential check underneath is a real multi-step OIDC exchange with
 *    Logto, cookies and all.
 *
 * Either way, once verified this only returns Logto's user id (`sub`) —
 * the backend still mints its own JWT via the existing JwtService, so
 * every other module (VPN, labs, admin, ranking) keeps working unchanged
 * against `users.id` exactly as before.
 */
@Injectable()
export class LogtoService {
  private readonly logger = new Logger(LogtoService.name);
  private readonly endpoint: string;
  private readonly adminEndpoint: string;
  /** What Logto itself was configured with (ENDPOINT/ADMIN_ENDPOINT in its
   *  own docker-compose environment) — required as the `Host` header on
   *  every call, see the httpRequest comment above. */
  private readonly publicHost: string;
  private readonly adminPublicHost: string;
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly m2mAppId: string;
  private readonly m2mAppSecret: string;
  private readonly redirectUri: string;
  private cachedM2mToken: M2mToken | null = null;

  constructor(private readonly config: ConfigService) {
    this.endpoint = this.config.get<string>('LOGTO_ENDPOINT') || 'http://logto:3001';
    this.adminEndpoint = this.config.get<string>('LOGTO_ADMIN_ENDPOINT') || 'http://logto:3002';
    this.publicHost = this.config.get<string>('LOGTO_PUBLIC_HOST') || 'localhost:3001';
    this.adminPublicHost = this.config.get<string>('LOGTO_ADMIN_PUBLIC_HOST') || 'localhost:3002';
    this.appId = this.config.get<string>('LOGTO_APP_ID') || '';
    this.appSecret = this.config.get<string>('LOGTO_APP_SECRET') || '';
    this.m2mAppId = this.config.get<string>('LOGTO_M2M_APP_ID') || '';
    this.m2mAppSecret = this.config.get<string>('LOGTO_M2M_APP_SECRET') || '';
    this.redirectUri = this.config.get<string>('LOGTO_REDIRECT_URI') || 'http://localhost:4000/api/auth/logto/callback';
  }

  /** Deterministic, Logto-username-safe slug — Logto's own username field
   *  only allows `[A-Za-z_]\w*`, so a raw email can't be used directly.
   *  The real email still gets stored separately as `primaryEmail`. */
  private static toLogtoUsername(email: string): string {
    const slug = email.toLowerCase().replace(/[^a-z0-9_]/g, '_');
    return /^[a-z_]/.test(slug) ? slug : `u_${slug}`;
  }

  private async getM2mToken(): Promise<string> {
    if (this.cachedM2mToken && this.cachedM2mToken.expiresAt > Date.now() + 30_000) {
      return this.cachedM2mToken.token;
    }
    const res = await httpRequest('POST', `${this.adminEndpoint}/oidc/token`, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: basicAuth(this.m2mAppId, this.m2mAppSecret),
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        resource: MANAGEMENT_API_RESOURCE,
        scope: 'all',
      }).toString(),
      hostHeader: this.adminPublicHost,
    });
    if (res.status !== 200) {
      this.logger.error(`Failed to get Logto M2M token: ${res.status} ${res.body}`);
      throw new Error('Logto M2M authentication failed');
    }
    const data = JSON.parse(res.body) as { access_token: string; expires_in: number };
    this.cachedM2mToken = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    return data.access_token;
  }

  /** Creates the user directly in Logto with a real password — no email
   *  verification loop needed since sign-up uses the `username` identifier
   *  (see sign-in experience config), not `email`. Returns Logto's user id. */
  async createUser(email: string, password: string): Promise<string> {
    const token = await this.getM2mToken();
    const username = LogtoService.toLogtoUsername(email);
    const res = await httpRequest('POST', `${this.endpoint}/api/users`, {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ username, password, primaryEmail: email }),
      hostHeader: this.publicHost,
    });
    if (res.status !== 200) {
      if (res.status === 422) {
        throw new ConflictException('Email already registered');
      }
      this.logger.error(`Logto user creation failed: ${res.status} ${res.body}`);
      throw new Error('Could not create identity in Logto');
    }
    const data = JSON.parse(res.body) as { id: string };
    return data.id;
  }

  /**
   * Runs the real OIDC authorization-code + PKCE flow against Logto's
   * Interaction API to check a username/password pair, entirely
   * server-to-server (manual cookie jar — nothing here auto-carries
   * cookies across calls). Returns Logto's `sub` on success; throws
   * UnauthorizedException on bad credentials.
   */
  async verifyCredentials(email: string, password: string): Promise<string> {
    const username = LogtoService.toLogtoUsername(email);
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const state = randomBytes(16).toString('hex');
    const jar = new CookieJar();

    // Step 1: kick off an authorization request — this is what creates the
    // interaction session server-side; Logto responds with a redirect (we
    // never follow *this specific one*, we just need the cookies it sets).
    const authParams = new URLSearchParams({
      client_id: this.appId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid profile',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      prompt: 'login',
    });
    const authRes = await httpRequest('GET', `${this.endpoint}/oidc/auth?${authParams.toString()}`, {
      hostHeader: this.publicHost,
    });
    jar.absorb(authRes);
    if (!jar.header()) {
      this.logger.error(`Logto did not start an interaction session (no cookies set). status=${authRes.status} body=${authRes.body.slice(0, 300)}`);
      throw new UnauthorizedException('Invalid credentials');
    }

    // Step 2: submit the identifier + password as the interaction's answer.
    const identifyRes = await httpRequest('PUT', `${this.endpoint}/api/interaction`, {
      headers: { 'Content-Type': 'application/json', Cookie: jar.header() },
      body: JSON.stringify({ event: 'SignIn', identifier: { username, password } }),
      hostHeader: this.publicHost,
    });
    jar.absorb(identifyRes);
    if (identifyRes.status !== 204) {
      return this.throwInvalid(identifyRes);
    }

    // Step 3: submit the interaction. This never hands back the code
    // directly — Logto's own API layer and the underlying oidc-provider
    // are two separate things, and resolving an interaction here just
    // returns a `redirectTo` back into oidc-provider's own `/oidc/auth/:id`
    // "resume" endpoint, which has to actually be *requested* (with the
    // same, growing cookie jar — oidc-provider sets its own session cookie
    // right here, distinct from Logto's `_interaction*` ones) for anything
    // to progress. That resume hop then does one of two things: redirects
    // straight to our redirect_uri with `?code=`, or — since this app asks
    // for the `profile` scope — redirects to `/consent` first, which needs
    // one more explicit `POST .../consent` before a *second* resume hop
    // finally produces the real code. followResumeChain walks that out.
    const submitRes = await httpRequest('POST', `${this.endpoint}/api/interaction/submit`, {
      headers: { Cookie: jar.header() },
      hostHeader: this.publicHost,
    });
    jar.absorb(submitRes);
    if (submitRes.status < 200 || submitRes.status >= 300) {
      return this.throwInvalid(submitRes);
    }
    const { redirectTo: firstResume } = JSON.parse(submitRes.body) as { redirectTo: string };
    const code = await this.followResumeChain(firstResume, jar);
    if (!code) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Step 4: the real token exchange, same as any OIDC client would do.
    const tokenRes = await httpRequest('POST', `${this.endpoint}/oidc/token`, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: basicAuth(this.appId, this.appSecret),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri,
        code_verifier: codeVerifier,
      }).toString(),
      hostHeader: this.publicHost,
    });
    if (tokenRes.status !== 200) {
      return this.throwInvalid(tokenRes);
    }
    const tokens = JSON.parse(tokenRes.body) as { access_token: string; id_token?: string };
    // Without a `resource` indicator (see the note above — we deliberately
    // don't send one), Logto issues an *opaque* access_token; only
    // `id_token` is guaranteed to be a real JWT carrying `sub`. Decode its
    // payload directly rather than pulling in a JWKS-verification library
    // for a token we just obtained ourselves, over a connection we trust
    // (the docker-internal network), one hop after minting it.
    if (!tokens.id_token) {
      this.logger.error('Logto token response had no id_token');
      throw new UnauthorizedException('Invalid credentials');
    }
    const payload = JSON.parse(Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString('utf8'));
    return payload.sub as string;
  }

  private throwInvalid(res: HttpResult): never {
    this.logger.warn(`Logto sign-in rejected: ${res.status} ${res.body.slice(0, 300)}`);
    throw new UnauthorizedException('Invalid credentials');
  }

  /**
   * Walks oidc-provider's own redirect chain after an interaction is
   * resolved: each hop is a GET to the previous `redirectTo`/`Location`,
   * carrying (and growing) the same cookie jar. Ends either at our real
   * `redirect_uri` (returns the `code`) or at `/consent`, which needs one
   * explicit `POST .../interaction/consent` before the chain can continue
   * — capped at a few hops so a genuinely unexpected response can't spin
   * forever instead of surfacing as a clear "invalid credentials".
   */
  private async followResumeChain(url: string, jar: CookieJar): Promise<string | null> {
    let next = url;
    for (let hop = 0; hop < 5; hop++) {
      const target = new URL(next);
      const res = await httpRequest('GET', `${this.endpoint}${target.pathname}${target.search}`, {
        headers: { Cookie: jar.header() },
        hostHeader: this.publicHost,
      });
      jar.absorb(res);

      const location = res.headers.location;
      if (!location) return null;
      if (location.startsWith(this.redirectUri)) {
        return new URL(location).searchParams.get('code');
      }
      if (location.startsWith('/consent')) {
        const consentRes = await httpRequest('POST', `${this.endpoint}/api/interaction/consent`, {
          headers: { 'Content-Type': 'application/json', Cookie: jar.header() },
          body: '{}',
          hostHeader: this.publicHost,
        });
        jar.absorb(consentRes);
        if (consentRes.status !== 200) return null;
        next = (JSON.parse(consentRes.body) as { redirectTo: string }).redirectTo;
        continue;
      }
      // Any other intermediate hop (e.g. another oidc-provider-internal
      // resume) — just keep following it with the accumulated cookies.
      next = location.startsWith('http') ? location : `${this.endpoint}${location}`;
    }
    return null;
  }
}
