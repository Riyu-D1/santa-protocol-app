import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/webhooks/fake", () => {
  it("hides the fake webhook in production unless explicitly enabled", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FAKE_PROVIDER_HTTP", "");
    const response = await POST(new Request("https://example.test/api/webhooks/fake", { method: "POST", body: "{}" }));
    expect(response.status).toBe(404);
  });
});
