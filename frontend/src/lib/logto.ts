import type { LogtoNextConfig } from '@logto/next';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const baseUrl = (process.env.LOGTO_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** Backend API resource indicator registered in Logto (API resources). */
export const API_RESOURCE = process.env.LOGTO_API_RESOURCE ?? '';

export const CALLBACK_PATH = '/api/auth/callback';

// Read lazily so `next build` doesn't need the secrets present.
export function getLogtoConfig(): LogtoNextConfig {
  return {
    endpoint: required('LOGTO_ENDPOINT'),
    appId: required('LOGTO_APP_ID'),
    appSecret: required('LOGTO_APP_SECRET'),
    baseUrl,
    cookieSecret: required('LOGTO_COOKIE_SECRET'),
    cookieSecure: baseUrl.startsWith('https://'),
    resources: API_RESOURCE ? [API_RESOURCE] : [],
  };
}

export const callbackUrl = `${baseUrl}${CALLBACK_PATH}`;
export { baseUrl };
