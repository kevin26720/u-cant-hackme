/** @type {import('next').NextConfig} */
const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://backend:4000';

// Security headers (ZAP: CSP, anti-clickjacking, nosniff). The full CSP starts as
// Report-Only so it can be tuned against real traffic without breaking pages;
// framing is already enforced via frame-ancestors / X-Frame-Options.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.unsplash.com https://source.unsplash.com",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'Content-Security-Policy-Report-Only', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // Default (bottom-left) sits on top of the auth panel's brand mark in dev.
  devIndicators: {
    position: 'bottom-right',
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'source.unsplash.com',
      },
    ],
  },
  // The module was called Comunidad before Phase 15A: old bookmarks still land on the Foro.
  async redirects() {
    return [{ source: '/comunidad', destination: '/foro', permanent: false }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/socket.io',        destination: `${backendUrl}/socket.io/` },
        { source: '/socket.io/',       destination: `${backendUrl}/socket.io/` },
        { source: '/socket.io/:path*', destination: `${backendUrl}/socket.io/:path*` },
      ],
      // No catch-all /api rewrite on purpose: rewrites in afterFiles run BEFORE
      // dynamic routes, so it would shadow app/api/[...path]/route.ts and send
      // requests to the backend without the Logto Bearer token. That route
      // handler is the authenticated proxy for everything under /api.
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
