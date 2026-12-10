import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  async headers() {
    const previewHosts = [
      "(?<host>.*\\.workers\\.dev)",
      "(?<host>.*\\.pages\\.dev)",
      "(?<host>.*\\.vercel\\.app)",
    ];

    return [
      ...previewHosts.map((hostPattern) => ({
        source: "/:path*",
        has: [
          {
            type: "host" as const,
            value: hostPattern,
          },
        ],
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive",
          },
        ],
      })),
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
