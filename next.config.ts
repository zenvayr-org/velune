import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Phase 6.2: only approved Cloudinary delivery paths (seeded artwork
    // under velune/**, signed admin uploads under velune/products/**).
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/*/image/upload/**",
      },
    ],
  },
};

export default nextConfig;
