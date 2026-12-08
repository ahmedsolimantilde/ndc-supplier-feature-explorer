import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Static CSP (no nonces – see node_modules/next/dist/docs/app/guides/content-security-policy.md).
 * The browser only ever talks to this app's own origin; Google is called exclusively from the server.
 * `upgrade-insecure-requests` is intentionally omitted so plain-HTTP internal deployments keep working.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Ignored by browsers over plain HTTP; enforced once the site is served over HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const turbopack: NextConfig["turbopack"] = {
  rules: {
    "*.css": {
      loaders: ["@tailwindcss/turbopack"],
      as: "*.css",
    },
  },
};

/**
 * Static export for GitHub Pages (`npm run build:static`, see scripts/build-static.mjs).
 * There is no server: route handlers, the proxy and instrumentation are named `*.server.ts(x)` and are
 * only picked up by the server build's pageExtensions. Cache Components / Partial Prefetching are not
 * supported with `output: "export"` (node_modules/next/dist/docs/app/guides/static-exports.md).
 */
const staticConfig: NextConfig = {
  output: "export",
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  trailingSlash: true,
  images: { unoptimized: true },
  pageExtensions: ["tsx", "ts"],
  poweredByHeader: false,
  turbopack,
};

/** Default: self-hosted Next.js server that syncs the workbook (Docker / `npm start`). */
const serverConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  pageExtensions: ["server.tsx", "server.ts", "tsx", "ts"],
  turbopack,
  async headers() {
    // API routes set their own Cache-Control (the dataset route relies on ETag revalidation).
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default process.env.STATIC_EXPORT === "1" ? staticConfig : serverConfig;
