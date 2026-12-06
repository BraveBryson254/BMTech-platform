import type { NextConfig } from "next";

/** STATIC_PREVIEW=1 builds a static review copy (no server features). */
const staticPreview = process.env.STATIC_PREVIEW === "1";

const nextConfig: NextConfig = {
  // Native/wasm database and image packages load at runtime, not bundled.
  // Uploads (photos, documents, CSV) go through server actions; Vercel allows 4.5 MB per request.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "sharp"],
  // Copyright year is fixed at build time; deploys refresh it.
  env: { NEXT_PUBLIC_BUILD_YEAR: String(new Date().getFullYear()) },
  ...(staticPreview && { output: "export", trailingSlash: true, images: { unoptimized: true } }),
  // Every page renders per request so it can carry a CSP nonce (see src/proxy.ts and ADR-013);
  // partial prerendering would serve a shared static shell whose scripts couldn't have one.
  // Defence in depth; authorisation itself is enforced on the server and in the database.
  async headers() {
    return staticPreview ? [] : [{
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "X-Frame-Options", value: "DENY" },
        // The full Content-Security-Policy (with a per-request nonce) is set in src/proxy.ts.
      ],
    }];
  },
  async redirects() {
    return [
      { source: "/marketplace", destination: "/shop", permanent: true },
      { source: "/professional-services", destination: "/services", permanent: true },
      { source: "/book", destination: "/services", permanent: false },
      { source: "/quote", destination: "/quotes/new", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
