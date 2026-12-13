import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "./lib/security/csp";

function nonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Next.js 16 Proxy (the middleware successor). It creates a fresh CSP nonce per
 * request and forwards the policy on the request so Next can stamp its own
 * runtime/flight scripts with the same nonce during rendering.
 */
export function proxy(request: NextRequest) {
  const value = nonce();
  const csp = contentSecurityPolicy(value);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", value);
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // HTML/API routes. Static build assets do not execute inline scripts and
      // already receive the non-CSP hardening headers from next.config.ts.
      source: "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)"
    }
  ]
};
