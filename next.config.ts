import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // Prevent Next.js from inferring the wrong workspace root on Windows
    // when there are multiple lockfiles on the machine.
    root: __dirname,
  },
};

export default nextConfig;
