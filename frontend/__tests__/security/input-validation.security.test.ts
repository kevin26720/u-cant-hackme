/**
 * SECURITY TEST SUITE — Input Validation
 *
 * Tests that user-facing inputs enforce correct format and length
 * constraints, and that common injection patterns don't crash the app
 * or trigger unintended behavior.
 */

import Cookies from 'js-cookie';
import { api, ApiError } from '@/lib/api';

jest.mock('js-cookie', () => ({ get: jest.fn().mockReturnValue('token') }));

function mockFetch(body: unknown, status = 200) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response);
}

beforeEach(() => jest.clearAllMocks());

// ─────────────────────────────────────────────────────────────────────────────
// Flag submission — value format
// ─────────────────────────────────────────────────────────────────────────────
describe('Input Validation — flag submission', () => {
  it('sends flag value as-is (hash comparison on server)', async () => {
    mockFetch({ message: 'Correct flag!', points: 100 });

    const result = await api.flags.submit('tmpl-1', 'CTF{my_flag_value}');
    expect(result.message).toBe('Correct flag!');
  });

  it('handles SQL injection payload without crashing the client', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);

    await expect(
      api.flags.submit('tmpl-1', "' OR 1=1; DROP TABLE flags; --"),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('handles XSS payload in flag without crashing the client', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);

    await expect(
      api.flags.submit('tmpl-1', '<script>alert(1)</script>'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('handles unicode / multibyte characters without crashing', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);

    await expect(
      api.flags.submit('tmpl-1', '🚀💣🔑 unicode payload ñéü'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('handles an empty flag string', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);

    await expect(api.flags.submit('tmpl-1', '')).rejects.toMatchObject({ status: 400 });
  });

  it('handles extremely long flag value without hanging', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);
    const longFlag = 'A'.repeat(10_000);

    await expect(api.flags.submit('tmpl-1', longFlag)).rejects.toMatchObject({ status: 400 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Registration — email and password validation
// ─────────────────────────────────────────────────────────────────────────────
describe('Input Validation — registration', () => {
  it('accepts a valid email and password', async () => {
    mockFetch({ message: 'Registration successful' });

    const result = await api.auth.register('user@example.com', 'SecurePass123!');
    expect(result.message).toBe('Registration successful');
  });

  it('handles SQL injection in email gracefully (server returns 400/500)', async () => {
    mockFetch({ message: 'Bad request' }, 400);

    await expect(
      api.auth.register("admin'--", 'password'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('handles XSS in email field gracefully', async () => {
    mockFetch({ message: 'Bad request' }, 400);

    await expect(
      api.auth.register('<script>alert(1)</script>@test.com', 'password'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('handles null-byte injection in password', async () => {
    mockFetch({ message: 'Bad request' }, 400);

    await expect(
      api.auth.register('user@example.com', 'pass\x00word'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('handles extremely long email without hanging', async () => {
    mockFetch({ message: 'Bad request' }, 400);
    const longEmail = 'a'.repeat(500) + '@b.com';

    await expect(api.auth.register(longEmail, 'pass')).rejects.toMatchObject({ status: 400 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Login — credentials input
// ─────────────────────────────────────────────────────────────────────────────
describe('Input Validation — login', () => {
  it('handles SQL injection in email field', async () => {
    mockFetch({ message: 'Invalid credentials' }, 401);

    await expect(
      api.auth.login("' OR '1'='1", 'anything'),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('handles CRLF injection in email', async () => {
    mockFetch({ message: 'Invalid credentials' }, 401);

    await expect(
      api.auth.login('user@test.com\r\nX-Injected: header', 'pass'),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('handles prototype pollution payload in credentials', async () => {
    mockFetch({ message: 'Invalid credentials' }, 401);
    const payload = '__proto__[admin]';

    await expect(
      api.auth.login(payload, 'pass'),
    ).rejects.toMatchObject({ status: 401 });

    // Prototype should NOT have been polluted
    const obj = {} as Record<string, unknown>;
    expect(obj['admin']).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API payload — JSON serialization
// ─────────────────────────────────────────────────────────────────────────────
describe('Input Validation — JSON payload integrity', () => {
  it('request body is always valid JSON', async () => {
    mockFetch({ message: 'Correct flag!', points: 100 });

    await api.flags.submit('tmpl-1', 'CTF{test}');

    const callBody: string = (global.fetch as jest.Mock).mock.calls[0][1].body;
    expect(() => JSON.parse(callBody)).not.toThrow();
  });

  it('special characters in flag are properly JSON-escaped', async () => {
    mockFetch({ message: 'Incorrect flag' }, 400);

    const specialFlag = 'CTF{"key":"val","nested":{"x":1}}';

    try {
      await api.flags.submit('tmpl-1', specialFlag);
    } catch {
      // expected to fail
    }

    const callBody: string = (global.fetch as jest.Mock).mock.calls[0][1].body;
    const parsed = JSON.parse(callBody);
    expect(parsed.flag).toBe(specialFlag);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Content-Type header — always JSON
// ─────────────────────────────────────────────────────────────────────────────
describe('Input Validation — Content-Type header', () => {
  it('always sends Content-Type: application/json on POST requests', async () => {
    mockFetch({ message: 'Registration successful' });

    await api.auth.register('u@test.com', 'pass');

    const callHeaders = (global.fetch as jest.Mock).mock.calls[0][1].headers;
    expect(callHeaders['Content-Type']).toBe('application/json');
  });
});
