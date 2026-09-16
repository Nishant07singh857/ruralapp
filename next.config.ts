import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Force webpack (default is Turbopack in Next 16) to reduce memory pressure in sandbox.
  // Turbopack's 30GB+ virtual memory usage triggers OOM-killer in 4GB containers.
};

export default nextConfig;
