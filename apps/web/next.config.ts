import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  // The end-to-end suite builds a copy that talks to a local API. It goes to
  // its own directory so out/, the one that is deployed, is never replaced.
  distDir: process.env.NEXT_DIST_DIR || undefined,
  trailingSlash: true,
  // Each language has a root layout of its own, so the page for a wrong address needs one too: app/global-not-found.tsx.
  experimental: { globalNotFound: true },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
