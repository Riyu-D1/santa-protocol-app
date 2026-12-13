/** Build the per-request Content Security Policy. The nonce is generated in proxy.ts. */
export function contentSecurityPolicy(nonce: string, nodeEnv = process.env.NODE_ENV): string {
  const devEval = nodeEnv === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devEval}`,
    // React/Next inline style attributes cannot be nonce-bound; the spec allows inline styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "upgrade-insecure-requests"
  ].join("; ");
}
