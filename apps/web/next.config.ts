import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // GramJS ships its own generated TL schema; keep it out of the webpack bundle.
  serverExternalPackages: ["telegram"]
};

export default nextConfig;