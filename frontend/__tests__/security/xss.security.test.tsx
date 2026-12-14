/**
 * SECURITY TEST SUITE — XSS (Cross-Site Scripting) Prevention
 *
 * Tests that the frontend does not execute or inject malicious scripts
 * through API responses, user inputs, or URL parameters.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { api, ApiError } from '@/lib/api';

// ─── Mock fetch globally ────────────────────────────────────────────────────
function mockFetch(body: unknown, status = 200) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response);
}


// ─────────────────────────────────────────────────────────────────────────────
// XSS via API response — data should be text, never evaluated as HTML
// ─────────────────────────────────────────────────────────────────────────────
describe('XSS — API response handling', () => {
  it('API client returns raw string data without evaluating it as HTML', async () => {
    const xssPayload = '<script>alert("xss")</script>';
    mockFetch({ message: xssPayload });

    // api.flags.submit returns the response body as-is (text)
    const result = await api.flags.submit('tmpl-1', 'CTF{test}');
    // The payload must be returned as a plain string, never executed
    expect(result.message).toBe(xssPayload);
    // document should NOT have any injected script tags from the API response
    expect(document.querySelector('script[data-xss]')).toBeNull();
  });

  it('ApiError message contains raw string and does not execute scripts', async () => {
    const xssPayload = '<img src=x onerror=alert(1)>';
    mockFetch({ message: xssPayload }, 400);

    let errorMessage = '';
    try {
      await api.flags.submit('tmpl', 'CTF{bad}');
    } catch (err) {
      if (err instanceof ApiError) errorMessage = err.message;
    }

    expect(errorMessage).toBe(xssPayload);
    // No onerror handler should have been triggered in the DOM
    expect(document.querySelectorAll('img[onerror]')).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// XSS via rendered text — React escapes by default
// ─────────────────────────────────────────────────────────────────────────────
describe('XSS — React text rendering (automatic escaping)', () => {
  it('renders XSS string as literal text, not as HTML', () => {
    const XSSDisplay = ({ value }: { value: string }) => <div>{value}</div>;
    const xss = '<script>alert(1)</script>';

    render(<XSSDisplay value={xss} />);

    // Should display the text
    expect(screen.getByText(xss)).toBeInTheDocument();
    // Should NOT create a real <script> element
    expect(document.querySelector('script')).toBeNull();
  });

  it('renders HTML entity strings as text, not markup', () => {
    const HTMLDisplay = ({ value }: { value: string }) => <span>{value}</span>;
    const html = '<b>bold</b><i>italic</i>';

    render(<HTMLDisplay value={html} />);

    // React should escape this — no actual <b> or <i> tags rendered inside span
    const span = screen.getByText(html);
    expect(span.innerHTML).not.toContain('<b>');
    expect(span.innerHTML).not.toContain('<i>');
  });

  it('img onerror payload does not execute when rendered as text', () => {
    const alertMock = jest.spyOn(window, 'alert').mockImplementation(() => {});
    const XSSImg = ({ src }: { src: string }) => <div>{src}</div>;

    render(<XSSImg src="<img src=x onerror=alert('xss')>" />);

    // alert should NOT have been called
    expect(alertMock).not.toHaveBeenCalled();
    alertMock.mockRestore();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// XSS via URL parameters — sanitizeRedirect blocks script injection
// ─────────────────────────────────────────────────────────────────────────────
describe('XSS — URL / redirect parameter sanitization', () => {
  it('sanitizeRedirect blocks javascript: protocol', () => {
    const { sanitizeRedirect } = require('@/lib/utils') as typeof import('@/lib/utils');
    const result = sanitizeRedirect('javascript:alert(document.cookie)');
    expect(result).toBe('/mapa');
    expect(result).not.toContain('javascript');
  });

  it('sanitizeRedirect blocks data: URI with HTML payload', () => {
    const { sanitizeRedirect } = require('@/lib/utils') as typeof import('@/lib/utils');
    const result = sanitizeRedirect('data:text/html,<script>alert(1)</script>');
    expect(result).toBe('/mapa');
    expect(result).not.toContain('data:');
  });

  it('sanitizeRedirect blocks encoded javascript: protocol', () => {
    const { sanitizeRedirect } = require('@/lib/utils') as typeof import('@/lib/utils');
    // URL-encoded j -> %6A
    const result = sanitizeRedirect('%6Aavascript:alert(1)');
    expect(result).toBe('/mapa');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// XSS via cookie — token not rendered in DOM
// ─────────────────────────────────────────────────────────────────────────────
describe('XSS — cookie / token exposure', () => {
  it('token value is never rendered as inner HTML', () => {
    const TokenDisplay = () => {
      // Simulates accidentally rendering a cookie value
      const fakeToken = '<script>window.__token=document.cookie</script>';
      return <div data-testid="safe">{fakeToken}</div>;
    };

    render(<TokenDisplay />);
    const div = screen.getByTestId('safe');

    // The div should contain the escaped text, not an actual script
    expect(div.querySelector('script')).toBeNull();
    expect(div.textContent).toContain('<script>');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 8G — the writeup Markdown renderer builds React elements only
// ─────────────────────────────────────────────────────────────────────────────
describe('XSS — challenge writeup Markdown (MarkdownView)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { MarkdownView } = require('@/components/skill-tree/markdown-view');

  it('shows HTML, scripts and links in a writeup as text, never as elements', () => {
    const md = [
      '# <img src=x onerror="window.__xss=1">',
      '<script>window.__xss=2</script>',
      '- [clic](javascript:window.__xss=3)',
      '`<iframe src="javascript:alert(1)">`',
      '```',
      '<svg onload="window.__xss=4">',
      '```',
    ].join('\n');
    const { container } = render(<MarkdownView source={md} />);
    for (const tag of ['img', 'script', 'a', 'iframe', 'svg']) {
      expect(container.querySelector(tag)).toBeNull();
    }
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
    expect(container.textContent).toContain('<script>window.__xss=2</script>');
    expect(container.textContent).toContain('<img src=x onerror="window.__xss=1">');
  });
});
