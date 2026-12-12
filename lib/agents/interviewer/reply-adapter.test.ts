import { afterEach, describe, expect, it, vi } from "vitest";
import timeoutFixture from "./fixtures/nebius-timeout.MOCK.json";
import {
  NEBIUS_REPLY_TIMEOUT_MS,
  lastTelemetry,
  reply,
  resetTelemetry,
  type ReplyRequest
} from "./reply-adapter";

const request: ReplyRequest = {
  system: "You are the Interviewer.",
  messages: [{ role: "user", content: "Write the next Interviewer text." }],
  maxTokens: 120
};

const env = {
  NEBIUS_API_KEY: "MOCK-nebius-key",
  NEBIUS_BASE_URL: "https://api.tokenfactory.nebius.com/v1/",
  NEBIUS_MODEL_ID: timeoutFixture.nebiusModel,
  OPENAI_API_KEY: "MOCK-openai-key",
  OPENAI_MODEL: timeoutFixture.openaiModel
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

describe("[MOCK] interviewer Nebius hot path", () => {
  afterEach(() => {
    resetTelemetry();
  });

  it("keeps the Nebius timeout at 4 seconds", () => {
    expect(NEBIUS_REPLY_TIMEOUT_MS).toBe(4000);
  });

  it("calls NEBIUS_MODEL_ID first and records usage from the completion", async () => {
    let clock = 1_000;
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.tokenfactory.nebius.com/v1/chat/completions");
      const body = JSON.parse(String(init?.body)) as { model: string; max_tokens: number };
      expect(body.model).toBe(timeoutFixture.nebiusModel);
      expect(body.max_tokens).toBe(120);
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe("Bearer MOCK-nebius-key");
      return jsonResponse({
        model: timeoutFixture.nebiusModel,
        choices: [{ message: { content: "What would make you smile?" } }],
        usage: { prompt_tokens: 40, completion_tokens: 5 }
      });
    });

    const result = await reply(request, {
      skipUpstream: true,
      fetchImpl,
      now: () => (clock += 25),
      env
    });

    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(result.text).toBe("What would make you smile?");
    expect(result.telemetry).toMatchObject({
      provider: "nebius",
      model: timeoutFixture.nebiusModel,
      latencyMs: 25,
      promptTokens: 40,
      completionTokens: 5,
      tokensPerSec: 200
    });
    expect(lastTelemetry(1)[0]).toEqual(result.telemetry);
  });

  it("falls back to OpenAI after a MOCK Nebius timeout", async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.includes("tokenfactory.nebius.com")) {
        await new Promise<never>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error("missing abort signal"));
            return;
          }
          if (signal.aborted) {
            reject(new DOMException("aborted", "AbortError"));
            return;
          }
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        });
      }

      expect(target).toBe("https://api.openai.com/v1/chat/completions");
      const body = JSON.parse(String(init?.body)) as { model: string };
      expect(body.model).toBe(timeoutFixture.openaiModel);
      return jsonResponse({
        model: timeoutFixture.openaiModel,
        choices: [{ message: { content: timeoutFixture.completion } }],
        usage: { prompt_tokens: 11, completion_tokens: 4 }
      });
    });

    const result = await reply(request, {
      skipUpstream: true,
      fetchImpl,
      timeoutMs: timeoutFixture.timeoutMs,
      env
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.text).toBe(timeoutFixture.completion);
    expect(result.telemetry.provider).toBe("openai-fallback");
    expect(result.telemetry.model).toBe(timeoutFixture.openaiModel);
    expect(result.telemetry.completionTokens).toBe(4);
    expect(lastTelemetry(1)[0]?.provider).toBe("openai-fallback");
  });
});
