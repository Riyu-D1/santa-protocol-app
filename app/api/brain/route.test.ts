import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST, resetBrainRateLimitForTests, runBrainSandbox } from "./route";

const guards = vi.hoisted(() => ({
  realSend: vi.fn(async () => {
    throw new Error("real outbound send is forbidden in /api/brain");
  }),
  getDatabaseClient: vi.fn(() => {
    throw new Error("real database access is forbidden in /api/brain");
  }),
  createPaymentRequest: vi.fn(async () => {
    throw new Error("real payment creation is forbidden in /api/brain");
  })
}));

vi.mock("@/lib/linq/outbound", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/linq/outbound")>();
  return { ...actual, send: guards.realSend };
});

vi.mock("@/lib/db/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/client")>();
  return { ...actual, getDatabaseClient: guards.getDatabaseClient };
});

vi.mock("@/lib/agents/treasurer/linq-payments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agents/treasurer/linq-payments")>();
  return { ...actual, createLinqPaymentRequest: guards.createPaymentRequest };
});

const telemetry = {
  provider: "mock" as const,
  model: "MOCK-test",
  latencyMs: 1,
  tokensPerSec: 0,
  promptTokens: 1,
  completionTokens: 1,
  at: "2026-12-12T00:00:00.000Z"
};

function brainRequest(body: unknown, ip = "198.51.100.40"): Request {
  return new Request("http://localhost/api/brain", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  resetBrainRateLimitForTests();
  guards.realSend.mockClear();
  guards.getDatabaseClient.mockClear();
  guards.createPaymentRequest.mockClear();
});

describe("runBrainSandbox", () => {
  it("runs a group question through the conductor and captures the sandbox reply", async () => {
    const reply = vi.fn(async () => ({ text: "The poll closes at the deadline. Text STOP to leave.", telemetry }));

    const result = await runBrainSandbox("When does the poll close?", reply);

    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({
        system: expect.stringContaining("Santa Protocol Conductor"),
        messages: [{ role: "user", content: "When does the poll close?" }]
      })
    );
    expect(result.reply).toContain("poll closes");
    expect(result.wouldReply).toBe(true);
    expect(result.sandbox).toBe("MOCK");
    expect(result.ai).toMatchObject({ model: "MOCK-test" });
    expect(guards.realSend).not.toHaveBeenCalled();
    expect(guards.getDatabaseClient).not.toHaveBeenCalled();
    expect(guards.createPaymentRequest).not.toHaveBeenCalled();
  });

  it("uses an in-memory game and cannot send a real text, write the real DB, or create a payment", async () => {
    const reply = vi.fn(async () => ({ text: "Sandbox answer.", telemetry }));

    const result = await runBrainSandbox("What is the budget?", reply);

    expect(result.reply).toBe("Sandbox answer.");
    expect(result.sandbox).toBe("MOCK");
    expect(guards.realSend).not.toHaveBeenCalled();
    expect(guards.getDatabaseClient).not.toHaveBeenCalled();
    expect(guards.createPaymentRequest).not.toHaveBeenCalled();
  });

  it("returns an empty reply when the conductor would stay silent", async () => {
    const reply = vi.fn(async () => ({ text: "unused", telemetry }));

    const result = await runBrainSandbox("hello there", reply);

    expect(result.reply).toBe("");
    expect(result.wouldReply).toBe(false);
    expect(reply).not.toHaveBeenCalled();
    expect(guards.realSend).not.toHaveBeenCalled();
    expect(guards.getDatabaseClient).not.toHaveBeenCalled();
  });
});

describe("POST /api/brain", () => {
  it("is public and returns the conductor sandbox result without a login", async () => {
    const response = await POST(brainRequest({ message: "hello there" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("ratelimit-limit")).toBe("12");
    await expect(response.json()).resolves.toMatchObject({ reply: "", wouldReply: false, sandbox: "MOCK" });
  });

  it("rejects invalid input without login or side effects", async () => {
    const response = await POST(brainRequest({ message: "" }, "198.51.100.41"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "message_required" });
    expect(guards.realSend).not.toHaveBeenCalled();
    expect(guards.getDatabaseClient).not.toHaveBeenCalled();
    expect(guards.createPaymentRequest).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON", async () => {
    const response = await POST(
      new Request("http://localhost/api/brain", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.42" },
        body: "{not-json"
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_json" });
  });

  it("lightly rate-limits repeated requests from one client", async () => {
    const ip = "198.51.100.43";
    for (let index = 0; index < 12; index += 1) {
      const response = await POST(brainRequest({ message: "hello there" }, ip));
      expect(response.status).toBe(200);
    }

    const limited = await POST(brainRequest({ message: "hello there" }, ip));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    expect(limited.headers.get("ratelimit-remaining")).toBe("0");

    const otherClient = await POST(brainRequest({ message: "hello there" }, "198.51.100.44"));
    expect(otherClient.status).toBe(200);
  });
});
