import { describe, expect, it, vi } from "vitest";
import { createAiClient, AiCostCapError } from "./client";

const env = {
  AI_BASE_URL: "https://ai.example/v1",
  AI_API_KEY: "test-key",
  AI_MODEL: "chat-model",
  AI_VISION_MODEL: "vision-model",
  AI_TRANSCRIBE_MODEL: "transcribe-model",
  AI_COST_CAP_PER_GAME_CENTS: "25"
};

function chatResponse(text: string) {
  return new Response(JSON.stringify({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 5, completion_tokens: 3 }
  }), { status: 200, headers: { "content-type": "application/json" } });
}

describe("vendor-neutral AI client", () => {
  it("calls an OpenAI-compatible chat endpoint with token and timeout controls", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => { void _url; void _init; return chatResponse('{"ok":true}');
    });
    const logs: unknown[] = [];
    const client = createAiClient({ env, fetchImpl: fetchImpl as typeof fetch, logger: (entry) => logs.push(entry) });
    expect(client).not.toBeNull();
    await expect(client!.chat({ messages: [{ role: "user", content: "Return json" }], maxTokens: 20, json: true })).resolves.toBe('{"ok":true}');
    expect(fetchImpl).toHaveBeenCalledWith("https://ai.example/v1/chat/completions", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ authorization: "Bearer test-key" })
    }));
    expect(String((fetchImpl.mock.calls[0]?.[1] as RequestInit).body)).toContain('"max_tokens":20');
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain("test-key");
  });

  it("enforces a preflight cost cap", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => { void _url; void _init; return chatResponse("too late");
    });
    const client = createAiClient({ env, fetchImpl: fetchImpl as typeof fetch });
    await expect(client!.chat({ messages: [{ role: "user", content: "x".repeat(10_000) }], maxTokens: 800, costCapCents: 1 })).rejects.toBeInstanceOf(AiCostCapError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("retries retryable provider failures once", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => { void _url; void _init; return new Response("unexpected"); })
    .mockResolvedValueOnce(new Response("busy", { status: 500 }))
      .mockResolvedValueOnce(chatResponse("done"));
    const client = createAiClient({ env, fetchImpl: fetchImpl as typeof fetch, timeoutMs: 100 });
    await expect(client!.chat({ messages: [{ role: "user", content: "hi" }], maxTokens: 10 })).resolves.toBe("done");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("uses the transcription endpoint for audio", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => { void _url; void _init; return new Response(JSON.stringify({ text: "a woolly scarf" }), { status: 200 }); });
    const client = createAiClient({ env, fetchImpl: fetchImpl as typeof fetch });
    await expect(client!.transcribe({ bytes: new Uint8Array([1, 2, 3]), mime: "audio/mpeg", durationSeconds: 3 })).resolves.toBe("a woolly scarf");
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://ai.example/v1/audio/transcriptions");
  });
});
