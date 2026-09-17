import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Force webpack (default is Turbopack in Next 16) to reduce memory pressure in sandbox.
  // Turbopack's 30GB+ virtual memory usage triggers OOM-killer in 4GB containers.
  webpack: (config, { dev }) => {
    if (dev) {
      // Disable webpack cache to reduce memory pressure in dev mode
      config.cache = false
    }
    return config
  },
  // Disable experimental features that may increase memory
  experimental: {
    optimizePackageImports: ['lucide-react', '@radix-ui/react-icons'],
  },
};

export default nextConfig;
