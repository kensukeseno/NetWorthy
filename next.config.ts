import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained build for the Docker image (Cloud Run)
  output: 'standalone',
};

export default nextConfig;
