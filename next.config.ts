import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    webpackMemoryOptimizations: true,
  },
  serverExternalPackages: ["satellite.js"],
  turbopack: {},
  webpack: (config, { dev, isServer }) => {
    if (!isServer) {
      // satellite.js uses node:module which webpack can't bundle for client
      config.resolve = config.resolve || {};
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
      };
    }

    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: [
          '**/.next/**',
          '**/data-clean/**',
          '**/dashboard-globe-ui/**',
          '**/orion-dashboard-react/**',
          '**/ragent-main/**',
          '**/*.xlsx',
        ],
      };
    }

    return config;
  },
};

export default nextConfig;
