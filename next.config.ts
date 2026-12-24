import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite (local development only) ships WASM; keep it out of the server bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
};

export default nextConfig;
