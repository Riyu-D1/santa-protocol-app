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

  it("sets the required non-CSP headers on every route", async () => {
    const headers = await headersFor("/");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    expect(headers.get("Strict-Transport-Security")).toContain("max-age=");
    // CSP is intentionally absent here: proxy.ts sets a per-request nonce.
    expect(headers.has("Content-Security-Policy")).toBe(false);
  });
});
