/**
 * SECURITY TEST SUITE — Input Validation
 *
 * Tests that user-facing inputs enforce correct format and length
 * constraints, and that common injection patterns don't crash the app
 * or trigger unintended behavior.
 */

import { api, ApiError } from '@/lib/api';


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
// Hostile identifiers — credentials are handled by Logto now, so the client
// only has to survive hostile values in the ids it sends to the backend
// ─────────────────────────────────────────────────────────────────────────────
describe('Input Validation — hostile identifiers', () => {
  it.each([
    ["' OR '1'='1"],
    ['<script>alert(1)</script>'],
    ['tmpl\x00id'],
    ['a'.repeat(500)],
    ['user@test.com\r\nX-Injected: header'],
    ['__proto__[admin]'],
  ])('handles %j as a template id without crashing', async (templateId) => {
    mockFetch({ message: 'Bad request' }, 400);

    await expect(api.labs.start(templateId)).rejects.toMatchObject({ status: 400 });

    const callBody: string = (global.fetch as jest.Mock).mock.calls[0][1].body;
    expect(JSON.parse(callBody).templateId).toBe(templateId);
    // Prototype should NOT have been polluted
    expect(({} as Record<string, unknown>)['admin']).toBeUndefined();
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
    mockFetch({ message: 'Correct flag!', points: 100 });

    await api.flags.submit('tmpl-1', 'CTF{test}');

    const callHeaders = (global.fetch as jest.Mock).mock.calls[0][1].headers;
    expect(callHeaders['Content-Type']).toBe('application/json');
  });
});
