import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

describe("security headers", () => {
  async function headersFor(path: string): Promise<Map<string, string>> {
    if (!nextConfig.headers) throw new Error("no headers configured");
    const rules = await nextConfig.headers();
    const rule = rules.find((candidate) => candidate.source === "/:path*" || path.startsWith(candidate.source.replace("/:path*", "/")));
    if (!rule) throw new Error(`no rule for ${path}`);
    return new Map(rule.headers.map((header) => [header.key, header.value]));
  }

  it("sets the required headers on every route", async () => {
    const headers = await headersFor("/");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    expect(headers.get("Strict-Transport-Security")).toContain("max-age=");
  });

  it("CSP allows no third-party scripts, frames or connections", async () => {
    const csp = headersValue(await headersFor("/live"));
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toMatch(/https?:\/\//); // no external origins anywhere
  });

  function headersValue(headers: Map<string, string>): string {
    const value = headers.get("Content-Security-Policy");
    if (!value) throw new Error("missing CSP");
    return value;
  }
});
