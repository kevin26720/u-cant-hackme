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
      afterFiles: [
        { source: '/api/:path*', destination: `${backendUrl}/api/:path*` },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;
