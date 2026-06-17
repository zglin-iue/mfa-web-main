import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    webpackMemoryOptimizations: true,
  },
  webpack: (config, { dev }) => {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: [
          '**/.next/**',
          '**/data-clean/**',
          '**/dashboard-globe-ui/**',
          '**/orion-dashboard-react/**',
          '**/*.xlsx',
        ],
      };
    }

    return config;
  },
};

export default nextConfig;
