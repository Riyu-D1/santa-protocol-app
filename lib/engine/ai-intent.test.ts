import { describe, expect, it, vi } from "vitest";
import { createAiIntentPort } from "./ai-intent";

describe("constrained AI intent fallback", () => {
  it("is disabled without AI configuration", () => {
    expect(createAiIntentPort({ env: {} })).toBeNull();
  });

  it("accepts only the fixed JSON intent enum", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: "{\"intent\":\"draw\",\"args\":{}}" } }]
    }), { status: 200 })) as unknown as typeof fetch;
    const port = createAiIntentPort({
      env: { AI_API_KEY: "test-key", AI_MODEL: "test-model", AI_BASE_URL: "https://ai.example.test/v1" },
      fetchImpl
    });
    const result = await port?.classify("shall we crack on");
    expect(result).toMatchObject({ intent: "draw", confidence: "ai", args: {} });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("rejects prose and unknown intents", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: "yes, start the draw" } }]
    }), { status: 200 })) as unknown as typeof fetch;
    const port = createAiIntentPort({
      env: { AI_API_KEY: "test-key", AI_MODEL: "test-model", AI_BASE_URL: "https://ai.example.test/v1" },
      fetchImpl,
      timeoutMs: 20
    });
    expect(await port?.classify("crack on")).toBeNull();
  });
});
