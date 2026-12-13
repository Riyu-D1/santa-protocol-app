import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchInboundMedia, mediaHostAllowed } from "./media";

describe("media fetch safety", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("allows provider/configured HTTPS media hosts and rejects others", () => {
    const env = {
      ...process.env,
      AI_MEDIA_ALLOWED_HOSTS: "media.example.test,.cdn.example.test",
      LINQ_API_BASE: "https://linq.example.test/api/partner/v3"
    };
    expect(mediaHostAllowed("https://api.twilio.com/2010/x", env)).toBe(true);
    expect(mediaHostAllowed("https://media.example.test/photo.jpg", env)).toBe(true);
    expect(mediaHostAllowed("https://images.cdn.example.test/photo.jpg", env)).toBe(true);
    expect(mediaHostAllowed("https://linq.example.test/media/1", env)).toBe(true);
    expect(mediaHostAllowed("https://169.254.169.254/latest", env)).toBe(false);
    expect(mediaHostAllowed("http://media.example.test/photo.jpg", env)).toBe(false);
  });

  it("rechecks redirected hosts instead of following redirects blindly", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://media.example.test/")) {
        return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest" } });
      }
      return new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "image/jpeg" } });
    });
    vi.stubGlobal("fetch", fetchImpl);
    await expect(fetchInboundMedia("https://media.example.test/photo.jpg", "image/jpeg", {
      ...process.env,
      AI_MEDIA_ALLOWED_HOSTS: "media.example.test"
    })).rejects.toThrow("media host not allowed");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
