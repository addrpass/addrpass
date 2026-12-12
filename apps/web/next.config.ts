import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  // The end-to-end suite builds a copy that talks to a local API. It goes to
  // its own directory so out/, the one that is deployed, is never replaced.
  distDir: process.env.NEXT_DIST_DIR || undefined,
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
