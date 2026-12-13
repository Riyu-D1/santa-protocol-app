import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./csp";

describe("contentSecurityPolicy", () => {
  it("uses a per-request nonce and no inline-script escape hatch", () => {
    const csp = contentSecurityPolicy("0123456789abcdef0123456789abcdef", "production");
    expect(csp).toContain("script-src 'self' 'nonce-0123456789abcdef0123456789abcdef' 'strict-dynamic'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("keeps all script/frame/connect sources same-origin", () => {
    const csp = contentSecurityPolicy("abc", "production");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/https?:\/\//);
  });

  it("allows inline styles, which React/Next require, but no third-party styles", () => {
    const csp = contentSecurityPolicy("abc", "production");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  });
});
