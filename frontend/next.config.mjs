/** @type {import('next').NextConfig} */
const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://backend:4000';

const nextConfig = {
  output: 'standalone',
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
