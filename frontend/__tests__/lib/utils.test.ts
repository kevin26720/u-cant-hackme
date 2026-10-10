import { cn, formatTimeRemaining, sanitizeRedirect } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────────────────
// cn — className merger (clsx + tailwind-merge)
// ─────────────────────────────────────────────────────────────────────────────
describe('cn()', () => {
  it('merges two class strings', () => {
    expect(cn('foo', 'bar')).toBe('foo bar');
  });

  it('resolves Tailwind conflicts — last value wins', () => {
    expect(cn('p-4', 'p-8')).toBe('p-8');
    expect(cn('text-red-500', 'text-blue-500')).toBe('text-blue-500');
  });

  it('ignores falsy values (false, null, undefined)', () => {
    expect(cn('base', false && 'ignored', undefined, null as any, 'end')).toBe(
      'base end',
    );
  });

  it('handles object syntax — includes truthy keys', () => {
    expect(cn({ 'text-red-500': true, 'text-blue-500': false })).toBe(
      'text-red-500',
    );
  });

  it('handles array syntax', () => {
    expect(cn(['a', 'b'])).toBe('a b');
  });

  it('returns empty string when called with no arguments', () => {
    expect(cn()).toBe('');
  });

  it('deduplicates identical classes', () => {
    expect(cn('font-bold', 'font-bold')).toBe('font-bold');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// formatTimeRemaining
// ─────────────────────────────────────────────────────────────────────────────
describe('formatTimeRemaining()', () => {
  // Freeze time so Date.now() is identical in test setup and inside the function
  const BASE = new Date('2024-01-15T10:00:00.000Z');

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(BASE);
  });
  afterEach(() => jest.useRealTimers());

  it('formats hours, minutes and seconds with zero-padding', () => {
    const future = new Date(BASE.getTime() + 3 * 3_600_000 + 25 * 60_000 + 10_000).toISOString();
    expect(formatTimeRemaining(future)).toBe('03:25:10');
  });

  it('returns 00:00:00 for a past date', () => {
    const past = new Date(BASE.getTime() - 5_000).toISOString();
    expect(formatTimeRemaining(past)).toBe('00:00:00');
  });

  it('returns 00:00:00 for current time', () => {
    const now = BASE.toISOString();
    expect(formatTimeRemaining(now)).toBe('00:00:00');
  });

  it('pads single-digit values', () => {
    const future = new Date(BASE.getTime() + 1 * 3_600_000 + 1 * 60_000 + 1_000).toISOString();
    expect(formatTimeRemaining(future)).toBe('01:01:01');
  });

  it('handles exactly 1 hour', () => {
    const future = new Date(BASE.getTime() + 3_600_000).toISOString();
    expect(formatTimeRemaining(future)).toBe('01:00:00');
  });

  it('handles 59 minutes 59 seconds', () => {
    const future = new Date(BASE.getTime() + 59 * 60_000 + 59_000).toISOString();
    expect(formatTimeRemaining(future)).toBe('00:59:59');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// sanitizeRedirect — security utility
// ─────────────────────────────────────────────────────────────────────────────
describe('sanitizeRedirect()', () => {
  it('allows safe relative paths starting with /', () => {
    expect(sanitizeRedirect('/labs')).toBe('/labs');
    expect(sanitizeRedirect('/dashboard/profile')).toBe('/dashboard/profile');
    expect(sanitizeRedirect('/ranking')).toBe('/ranking');
  });

  it('returns /labs for empty string', () => {
    expect(sanitizeRedirect('')).toBe('/labs');
  });

  it('returns /labs for null/undefined', () => {
    expect(sanitizeRedirect(null as any)).toBe('/labs');
    expect(sanitizeRedirect(undefined as any)).toBe('/labs');
  });

  it('blocks external http:// URLs', () => {
    expect(sanitizeRedirect('http://evil.com')).toBe('/labs');
    expect(sanitizeRedirect('https://evil.com/steal')).toBe('/labs');
  });

  it('blocks protocol-relative URLs (//)', () => {
    expect(sanitizeRedirect('//evil.com')).toBe('/labs');
  });

  it('blocks javascript: protocol', () => {
    expect(sanitizeRedirect('javascript:alert(1)')).toBe('/labs');
    expect(sanitizeRedirect('JAVASCRIPT:alert(1)')).toBe('/labs');
  });

  it('blocks data: URIs', () => {
    expect(sanitizeRedirect('data:text/html,<script>alert(1)</script>')).toBe(
      '/labs',
    );
  });

  it('blocks backslash path confusion', () => {
    expect(sanitizeRedirect('\\evil.com')).toBe('/labs');
  });
});
