import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

describe("/api/jobs/run", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires the cron bearer secret", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    const response = await GET(new Request("https://example.test/api/jobs/run", {
      headers: { authorization: "Bearer wrong" }
    }));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ ok: false, error: "unauthorised" });
  });
});
