import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST, resetLuxorRateLimitForTests } from "./route";

const originalKey = process.env.LUXOR_API_KEY;
const originalMode = process.env.LUXOR_MODE;

function request(body: unknown, ip = "203.0.113.10") {
  return new Request("http://localhost/api/luxor/run", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  resetLuxorRateLimitForTests();
  delete process.env.LUXOR_API_KEY;
  process.env.LUXOR_MODE = "mock";
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.LUXOR_API_KEY;
  else process.env.LUXOR_API_KEY = originalKey;
  if (originalMode === undefined) delete process.env.LUXOR_MODE;
  else process.env.LUXOR_MODE = originalMode;
});

describe("POST /api/luxor/run", () => {
  it("validates wish length, budget range and currency", async () => {
    const response = await POST(
      request({ wish: "x".repeat(301), budget: 501, currency: "JPY" })
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("INVALID_INPUT");
    expect(body.error.issues.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain("x".repeat(301));
  });

  it("returns a clearly labelled mock result offline", async () => {
    const response = await POST(request({ wish: "likes hiking, hates clutter", budget: 20, currency: "GBP" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.mode).toBe("mock");
    expect(body.label).toBe("SIMULATED (mock, no Luxor sandbox)");
    expect(body.sessionId).toBeNull();
    expect(body.listings).toHaveLength(3);
  });

  it("rate-limits repeated runs from one client", async () => {
    const payload = { wish: "likes hiking", budget: 20, currency: "GBP" };
    for (let index = 0; index < 5; index += 1) {
      const response = await POST(request(payload, "198.51.100.20"));
      expect(response.status).toBe(200);
    }

    const limited = await POST(request(payload, "198.51.100.20"));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();

    const otherClient = await POST(request(payload, "198.51.100.21"));
    expect(otherClient.status).toBe(200);
  });
});
