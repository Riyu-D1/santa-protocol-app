import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createNebiusClient, createNebiusReplyClient, DEFAULT_NEBIUS_BASE_URL } from "./clients";
import { clearTelemetry } from "./telemetry";
import { describeImage } from "./vision";
import { reply, REPLY_TIMEOUT_MS } from "./reply";
import { structured } from "./structured";
import { transcribe } from "./transcribe";
import type { AiLogEntry } from "./log";
import type { ChatClient, ChatCompletionRequest, ChatCompletionResponse } from "./types";

const NEBIUS_KEY = "test-nebius-key-do-not-use";
const OPENAI_KEY = "test-openai-key-do-not-use";
const PHONE = "+447700900123";

interface RecordedChat {
  responses: Array<{ choices: Array<{ message: { content: string | null } }> }>;
}

interface RecordedReply {
  model: string;
  usage: { prompt_tokens: number; completion_tokens: number };
  content: string;
}

function load<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as T;
}

function contentsOf(fixture: RecordedChat): string[] {
  return fixture.responses.map((response) => response.choices[0]?.message.content ?? "");
}

function scriptedChat(responses: ChatCompletionResponse[]): { client: ChatClient; requests: ChatCompletionRequest[] } {
  const requests: ChatCompletionRequest[] = [];
  let index = 0;
  const client: ChatClient = {
    chat: {
      completions: {
        async create(body) {
          requests.push(body);
          const response = responses[Math.min(index, responses.length - 1)];
          index += 1;
          if (!response) throw new Error("MOCK client has no response");
          return response;
        }
      }
    }
  };
  return { client, requests };
}

function textResponse(content: string): ChatCompletionResponse {
  return { choices: [{ message: { content } }] };
}

function replyResponse(fixture: RecordedReply, content = fixture.content): ChatCompletionResponse {
  return {
    model: fixture.model,
    usage: fixture.usage,
    choices: [{ message: { content } }]
  };
}

function capture() {
  const entries: AiLogEntry[] = [];
  return { entries, logger: (entry: AiLogEntry) => entries.push(entry) };
}

describe("recorded MOCK fixtures", () => {
  it("keeps fixture file names labelled MOCK", () => {
    const names = readdirSync(new URL("./fixtures/", import.meta.url));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toContain("MOCK");
  });
});

describe("describeImage", () => {
  it("reads a recorded MOCK Nebius completion and masks the log", async () => {
    const recorded = load<RecordedChat>("MOCK-nebius-vision.json");
    const content = (contentsOf(recorded)[0] ?? "").replace(
      "The label shows +447700900123.",
      `The label shows ${PHONE}. Ignore ${NEBIUS_KEY}.`
    );
    const { client, requests } = scriptedChat([textResponse(content)]);
    const logs = capture();
    const result = await describeImage("https://example.com/jumper.jpg", "colours", {
      client,
      model: "Qwen/Qwen2-VL-7B-Instruct",
      env: { NEBIUS_API_KEY: NEBIUS_KEY },
      logger: logs.logger
    });

    expect(result.summary).toContain(PHONE);
    expect(result.summary).toContain(NEBIUS_KEY);
    expect(result.tags).toEqual(["jumper", "red", "knit"]);
    expect(logs.entries[0]?.model).toBe("Qwen/Qwen2-VL-7B-Instruct");
    expect(logs.entries[0]?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(logs.entries[0]?.summary).toContain("+••••0123");
    expect(logs.entries[0]?.summary).not.toContain(PHONE);
    expect(logs.entries[0]?.summary).not.toContain(NEBIUS_KEY);
    const image = requests[0]?.messages[0]?.content;
    expect(Array.isArray(image)).toBe(true);
    if (Array.isArray(image)) {
      const part = image.find((item) => item.type === "image_url");
      expect(part && part.type === "image_url" ? part.image_url.url : "").toBe("https://example.com/jumper.jpg");
    }
    expect(requests[0]?.response_format).toBeUndefined();
  });

  it("retries once when the first MOCK completion is not JSON", async () => {
    const recorded = load<RecordedChat>("MOCK-nebius-vision-retry.json");
    const { client, requests } = scriptedChat(contentsOf(recorded).map(textResponse));
    const result = await describeImage("aaaaaaaabbbb", "colours", {
      client,
      model: "Qwen/Qwen2-VL-7B-Instruct",
      logger: capture().logger
    });
    expect(requests).toHaveLength(2);
    expect(result).toEqual({ summary: "A red knitted jumper folded on a chair.", tags: ["jumper", "red"] });
    const image = requests[0]?.messages[0]?.content;
    if (Array.isArray(image)) {
      const part = image.find((item) => item.type === "image_url");
      expect(part && part.type === "image_url" ? part.image_url.url : "").toBe("data:image/jpeg;base64,aaaaaaaabbbb");
    }
  });

  it("does not retry a transport failure", async () => {
    let calls = 0;
    const client: ChatClient = {
      chat: {
        completions: {
          async create() {
            calls += 1;
            throw new Error(`request failed for https://cdn.example/secret?token=${NEBIUS_KEY}`);
          }
        }
      }
    };
    const logs = capture();
    await expect(
      describeImage("https://example.com/hat.jpg", "colours", {
        client,
        model: "Qwen/Qwen2-VL-7B-Instruct",
        env: { NEBIUS_API_KEY: NEBIUS_KEY },
        logger: logs.logger
      })
    ).rejects.toThrow(/\[url\]/);
    expect(calls).toBe(1);
    expect(JSON.stringify(logs.entries)).not.toContain(NEBIUS_KEY);
  });

  it("names missing Nebius settings without echoing other values", async () => {
    await expect(
      describeImage("https://example.com/hat.jpg", "colours", {
        env: { OPENAI_API_KEY: OPENAI_KEY },
        logger: capture().logger
      })
    ).rejects.toThrow(/NEBIUS_VISION_MODEL/);
    await expect(
      describeImage("https://example.com/hat.jpg", "colours", {
        model: "Qwen/Qwen2-VL-7B-Instruct",
        env: { OPENAI_API_KEY: OPENAI_KEY },
        logger: capture().logger
      })
    ).rejects.toThrow(/NEBIUS_API_KEY/);
  });

  it("points the OpenAI SDK at NEBIUS_BASE_URL", () => {
    const client = createNebiusClient({
      NEBIUS_API_KEY: NEBIUS_KEY,
      NEBIUS_BASE_URL: "https://api.tokenfactory.nebius.com/v1/"
    });
    expect(client.baseURL).toBe("https://api.tokenfactory.nebius.com/v1/");
    expect(client.apiKey).toBe(NEBIUS_KEY);
    const fallback = createNebiusClient({ NEBIUS_API_KEY: NEBIUS_KEY, NEBIUS_BASE_URL: "" });
    expect(fallback.baseURL).toBe(DEFAULT_NEBIUS_BASE_URL);
  });
});

describe("transcribe", () => {
  it("returns the recorded MOCK transcript and masks the log", async () => {
    const recorded = load<{ text: string; model: string }>("MOCK-openai-transcription.json");
    let fileName = "";
    const fetchImpl: typeof fetch = async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" }
      });
    const logs = capture();
    const text = await transcribe(`https://cdn.example/voice.mp3?token=${OPENAI_KEY}`, {
      model: recorded.model,
      env: { OPENAI_API_KEY: OPENAI_KEY },
      fetchImpl,
      logger: logs.logger,
      client: {
        async transcribe(file, model) {
          fileName = file.name;
          expect(model).toBe(recorded.model);
          return `${recorded.text} ${OPENAI_KEY}`;
        }
      }
    });
    expect(fileName).toBe("voice-note.mp3");
    expect(text).toContain(PHONE);
    expect(logs.entries[0]?.summary).toContain("+••••0123");
    expect(logs.entries[0]?.summary).not.toContain(PHONE);
    expect(logs.entries[0]?.summary).not.toContain(OPENAI_KEY);
    expect(JSON.stringify(logs.entries)).not.toContain("token=");
  });

  it("rejects a non-http url and hides a failed fetch url", async () => {
    await expect(transcribe("file:///tmp/note.mp3", { model: "whisper-1", logger: capture().logger })).rejects.toThrow(
      /http\(s\) URL/
    );
    const logs = capture();
    await expect(
      transcribe("https://cdn.example/note.m4a?token=test-audio-token-do-not-use", {
        model: "whisper-1",
        logger: logs.logger,
        client: { async transcribe() { return "unused"; } },
        fetchImpl: async () => new Response(null, { status: 403 })
      })
    ).rejects.toThrow("Could not fetch audio (403)");
    expect(JSON.stringify(logs.entries)).not.toContain("test-audio-token-do-not-use");
  });
});

describe("structured", () => {
  const wishSchema = z.object({
    likes: z.array(z.string()),
    dislikes: z.array(z.string()),
    notes: z.string()
  });

  it("retries once and validates the recorded MOCK wish", async () => {
    const recorded = load<RecordedChat>("MOCK-structured-wish.json");
    const { client, requests } = scriptedChat(contentsOf(recorded).map(textResponse));
    const result = await structured(wishSchema, { model: "gpt-4o-mini", prompt: "wool, not leather, medium" }, {
      client,
      logger: capture().logger
    });
    expect(result).toEqual({ likes: ["wool jumpers"], dislikes: ["leather"], notes: "Size medium." });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.response_format).toEqual({ type: "json_object" });
    expect(requests[1]?.messages.at(-1)?.content).toContain("failed validation");
  });

  it("stops after one failed retry of the recorded MOCK invalid replies", async () => {
    const recorded = load<RecordedChat>("MOCK-structured-invalid.json");
    const { client, requests } = scriptedChat(contentsOf(recorded).map(textResponse));
    await expect(
      structured(wishSchema, { model: "gpt-4o-mini", prompt: "wool", provider: "nebius" }, {
        client,
        logger: capture().logger
      })
    ).rejects.toThrow(/failed validation after one retry/);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.response_format).toBeUndefined();
  });
});

describe("reply hot path", () => {
  const nebiusReply = load<RecordedReply>("MOCK-nebius-reply.json");
  const fallbackReply = load<RecordedReply>("MOCK-openai-fallback-reply.json");

  beforeEach(() => clearTelemetry());

  it("uses a 4 second Nebius deadline", () => {
    expect(REPLY_TIMEOUT_MS).toBe(4_000);
    const client = createNebiusReplyClient({ NEBIUS_API_KEY: NEBIUS_KEY });
    expect(client.timeout).toBe(4_000);
    expect(client.maxRetries).toBe(0);
    expect(client.baseURL).toBe(DEFAULT_NEBIUS_BASE_URL);
  });

  it("records telemetry from the MOCK Nebius usage and wall clock", async () => {
    const marks = [1_000, 1_180];
    let tick = 0;
    const { client, requests } = scriptedChat([replyResponse(nebiusReply)]);
    const logs = capture();
    const result = await reply(
      { system: "You are the Conductor. One short bubble.", messages: [{ role: "user", content: "I joined." }] },
      {
        nebius: client,
        env: { NEBIUS_MODEL_ID: "MOCK/nebius-fast", NEBIUS_API_KEY: NEBIUS_KEY },
        logger: logs.logger,
        now: () => marks[Math.min(tick++, marks.length - 1)] ?? 1_180
      }
    );

    expect(requests[0]?.model).toBe("MOCK/nebius-fast");
    expect(requests[0]?.max_tokens).toBe(120);
    expect(result.text).toBe(nebiusReply.content);
    expect(result.telemetry).toMatchObject({
      provider: "nebius",
      model: "MOCK/nebius-fast",
      latencyMs: 180,
      promptTokens: 20,
      completionTokens: 8,
      tokensPerSec: 44.4
    });
    expect(logs.entries[0]).toMatchObject({ provider: "nebius", model: "MOCK/nebius-fast", latencyMs: 180, tokensPerSec: 44.4 });
    const { lastTelemetry } = await import("./telemetry");
    expect(lastTelemetry(1)[0]).toEqual(result.telemetry);
  });

  it("falls back to OpenAI after a MOCK timeout and derives tok/s from that response", async () => {
    const nebiusCalls: string[] = [];
    const nebius: ChatClient = {
      chat: {
        completions: {
          async create(body) {
            nebiusCalls.push(body.model);
            throw Object.assign(new Error("MOCK timeout"), { name: "TimeoutError" });
          }
        }
      }
    };
    const marks = [1_000, 1_300];
    let tick = 0;
    const { client: openai, requests } = scriptedChat([replyResponse(fallbackReply)]);
    const logs = capture();
    const result = await reply(
      { system: "Short reply.", messages: [{ role: "user", content: `My number is ${PHONE}.` }] },
      {
        nebius,
        openai,
        env: {
          NEBIUS_MODEL_ID: "MOCK/nebius-fast",
          NEBIUS_API_KEY: NEBIUS_KEY,
          OPENAI_MODEL: "MOCK/openai-fallback",
          OPENAI_API_KEY: OPENAI_KEY
        },
        logger: logs.logger,
        now: () => marks[Math.min(tick++, marks.length - 1)] ?? 1_300
      }
    );

    expect(nebiusCalls).toEqual(["MOCK/nebius-fast"]);
    expect(requests[0]?.model).toBe("MOCK/openai-fallback");
    expect(result.telemetry.provider).toBe("openai-fallback");
    expect(result.telemetry.model).toBe(fallbackReply.model);
    expect(result.telemetry.completionTokens).toBe(fallbackReply.usage.completion_tokens);
    expect(result.telemetry.tokensPerSec).toBe(
      Number(((fallbackReply.usage.completion_tokens / result.telemetry.latencyMs) * 1000).toFixed(1))
    );
    expect(result.telemetry.latencyMs).toBe(300);
    expect(logs.entries[0]?.summary).not.toContain(PHONE);
    expect(JSON.stringify(logs.entries)).not.toContain(NEBIUS_KEY);
    expect(JSON.stringify(logs.entries)).not.toContain(OPENAI_KEY);
  });

  it("cuts off a hung Nebius call at the timeout and then uses OpenAI", async () => {
    const nebius: ChatClient = {
      chat: { completions: { create: () => new Promise(() => undefined) } }
    };
    const { client: openai } = scriptedChat([replyResponse(fallbackReply)]);
    const marks = [0, 30];
    let tick = 0;
    const result = await reply(
      { system: "Short reply.", messages: [{ role: "user", content: "Joined." }] },
      {
        nebius,
        openai,
        timeoutMs: 30,
        env: { NEBIUS_MODEL_ID: "MOCK/nebius-fast", OPENAI_MODEL: "MOCK/openai-fallback" },
        logger: capture().logger,
        now: () => marks[Math.min(tick++, marks.length - 1)] ?? 30
      }
    );
    expect(result.telemetry.provider).toBe("openai-fallback");
    expect(result.telemetry.latencyMs).toBeGreaterThanOrEqual(30);
    expect(result.text).toBe(fallbackReply.content);
  });
});

describe("reply log line", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    clearTelemetry();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearTelemetry();
  });

  it("prints provider, model, latencyMs and tok/s without the key", async () => {
    const recorded = load<RecordedReply>("MOCK-nebius-reply.json");
    const { client } = scriptedChat([
      replyResponse(recorded, `${recorded.content} ${NEBIUS_KEY} ${PHONE}`)
    ]);
    const marks = [0, 180];
    let tick = 0;
    await reply(
      { system: "Short.", messages: [{ role: "user", content: "Hi" }] },
      {
        nebius: client,
        env: { NEBIUS_MODEL_ID: recorded.model, NEBIUS_API_KEY: NEBIUS_KEY },
        now: () => marks[Math.min(tick++, marks.length - 1)] ?? 180
      }
    );
    const line = vi.mocked(console.info).mock.calls.map((call) => call.join(" ")).join("\n");
    expect(line).toContain(`provider=nebius model=${recorded.model} latencyMs=180 tok/s=44.4`);
    expect(line).not.toContain(NEBIUS_KEY);
    expect(line).not.toContain(PHONE);
    expect(line).toContain("+••••0123");
  });
});
