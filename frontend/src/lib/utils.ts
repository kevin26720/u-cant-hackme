import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Sanitizes a redirect URL to prevent open-redirect attacks.
 * Only allows relative paths that start with "/" (excluding "//").
 * Blocks: external URLs, protocol-relative URLs, javascript:, data:, vbscript:
 */
export function sanitizeRedirect(url: string | null | undefined): string {
  const DEFAULT = '/mapa';
  if (!url) return DEFAULT;

  const trimmed = url.trim();
  if (!trimmed) return DEFAULT;

  // Block any non-relative path
  if (!trimmed.startsWith('/')) return DEFAULT;

  // Block protocol-relative URLs (//evil.com)
  if (trimmed.startsWith('//')) return DEFAULT;

  // Browsers treat '\' as '/' and strip tabs/newlines, so '/\host' and
  // '/<TAB>/host' would become '//host'. Reject both anywhere in the path.
  if (trimmed.includes('\\')) return DEFAULT;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return DEFAULT;

  // Block javascript:, data:, vbscript: encoded after the first slash
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('javascript:') ||
    lower.includes('data:') ||
    lower.includes('vbscript:')
  ) {
    return DEFAULT;
  }

  return trimmed;
}

export function formatTimeRemaining(expiresAt: string): string {
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return '00:00:00';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
