import { describe, expect, it, vi } from "vitest";
import { POST, rateLimitAllows, runBrainSandbox } from "./route";

const telemetry = {
  provider: "mock" as const,
  model: "MOCK-test",
  latencyMs: 1,
  tokensPerSec: 0,
  promptTokens: 1,
  completionTokens: 1,
  at: "2026-12-12T00:00:00.000Z"
};

describe("runBrainSandbox", () => {
  it("runs a group question through the conductor and captures the sandbox reply", async () => {
    const reply = vi.fn(async () => ({ text: "The poll closes at the deadline. Text STOP to leave.", telemetry }));
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const result = await runBrainSandbox("When does the poll close?", reply);

    expect(reply).toHaveBeenCalledTimes(1);
    expect(result.reply).toContain("poll closes");
    expect(result.wouldReply).toBe(true);
    expect(result.sandbox).toBe("MOCK");
    expect(result.ai).toMatchObject({ model: "MOCK-test" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses an in-memory game and cannot send a real text or create a payment", async () => {
    const reply = vi.fn(async () => ({ text: "Sandbox answer.", telemetry }));

    const result = await runBrainSandbox("What is the budget?", reply);

    expect(result.reply).toBe("Sandbox answer.");
    expect(result.sandbox).toBe("MOCK");
    expect(JSON.stringify(result)).not.toMatch(/payment|checkout|charge/i);
  });

  it("returns an empty reply when the conductor would stay silent", async () => {
    const reply = vi.fn(async () => ({ text: "unused", telemetry }));
    const result = await runBrainSandbox("hello there", reply);
    expect(result.reply).toBe("");
    expect(result.wouldReply).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });
});

describe("POST /api/brain", () => {
  it("rejects invalid input without login or side effects", async () => {
    const response = await POST(
      new Request("http://localhost/api/brain", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "brain-test-invalid" },
        body: JSON.stringify({ message: "" })
      })
    );
    expect(response.status).toBe(400);
  });

  it("lightly rate-limits repeated requests", async () => {
    const key = `brain-test-${Date.now()}`;
    for (let index = 0; index < 12; index += 1) expect(rateLimitAllows(key)).toBe(true);
    expect(rateLimitAllows(key)).toBe(false);
  });
});
