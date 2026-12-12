import type { NextConfig } from "next";

/**
 * Security headers (final public-launch spec). CSP notes:
 * - No third-party script or frame sources at all: the only outbound calls the
 *   product makes are server-side, to the configured providers.
 * - `script-src`/`style-src` carry 'unsafe-inline' because the Next.js runtime
 *   injects inline bootstrap scripts and React inline styles; nonce plumbing
 *   is recorded as a limitation in docs/DECISIONS.md. Everything else is tight:
 *   no external frames, images, fonts, or connections beyond self + data: URIs
 *   (the landing QR code is a generated data URL).
 * - `connect-src` includes the SSE stream the live board uses, which is same-origin.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "upgrade-insecure-requests"
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  {
    key: "Permissions-Policy",
    value: "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()"
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders
      }
    ];
  }
};

export default nextConfig;
