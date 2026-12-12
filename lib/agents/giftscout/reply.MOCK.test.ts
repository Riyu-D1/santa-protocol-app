import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { composeGiftScoutMessage } from "./message";
import {
  clearReplyTelemetry,
  giftScoutReply,
  lastReplyTelemetry,
  NEBIUS_REPLY_TIMEOUT_MS
} from "./reply";

// MOCK: lib/ai.reply is live and would call OpenAI with the MOCK key.
// Throwing NotImplemented keeps these tests on the injected fetch client.
vi.mock("../../ai", async () => {
  const { NotImplementedError } = await import("../../types");
  return {
    reply(): Promise<never> {
      throw new NotImplementedError("lib/ai", "reply");
    }
  };
});

const realFetch = globalThis.fetch;

const ideas = [
  { title: "Wool socks", est_price_minor: 1200, currency: "gbp" },
  { title: "Sketchbook", est_price_minor: 800, currency: "gbp" },
  { title: "Tea towel", est_price_minor: 600, currency: "gbp" }
];

const envKeys = ["NEBIUS_API_KEY", "NEBIUS_MODEL_ID", "NEBIUS_BASE_URL", "OPENAI_API_KEY", "OPENAI_MODEL"] as const;
const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]])) as Record<
  (typeof envKeys)[number],
  string | undefined
>;

function restoreEnv(): void {
  for (const key of envKeys) {
    const value = previous[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function jsonResponse(content: string, promptTokens: number, completionTokens: number): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens }
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

describe("Gift Scout Nebius reply", () => {
  beforeEach(() => {
    globalThis.fetch = async () => {
      throw new Error("MOCK reply tests must not call the network");
    };
  });

  afterEach(() => {
    restoreEnv();
    clearReplyTelemetry();
    globalThis.fetch = realFetch;
  });

  it("uses Nebius NEBIUS_MODEL_ID and records telemetry from the response", async () => {
    process.env.NEBIUS_API_KEY = "MOCK-nebius-key";
    process.env.NEBIUS_MODEL_ID = "MOCK-nebius-model";
    process.env.NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
    process.env.OPENAI_API_KEY = "MOCK-openai-key";
    process.env.OPENAI_MODEL = "MOCK-openai-model";
    const calls: string[] = [];
    const logs: string[] = [];
    const original = console.info;
    console.info = (line?: unknown) => {
      logs.push(String(line));
    };

    try {
      const message = await composeGiftScoutMessage(ideas, (request) =>
        giftScoutReply(request, {
          timeoutMs: 50,
          now: (() => {
            let clock = 1_000;
            return () => {
              clock += 25;
              return clock;
            };
          })(),
          fetchImpl: async (input) => {
            const url = String(input);
            calls.push(url);
            expect(url).toContain("api.tokenfactory.nebius.com");
            return jsonResponse(
              "Three ideas under the budget. Text STOP if you want to leave.\n1. **Wool socks**, £12.00\n2. Sketchbook, £8.00\n3. Tea towel, £6.00",
              17,
              9
            );
          }
        })
      );

      expect(calls).toHaveLength(1);
      expect(message).toContain("Wool socks");
      expect(message).not.toContain("**");
      expect(message).toContain("£12.00");
      const telemetry = lastReplyTelemetry(1)[0];
      expect(telemetry?.provider).toBe("nebius");
      expect(telemetry?.model).toBe("MOCK-nebius-model");
      expect(telemetry?.promptTokens).toBe(17);
      expect(telemetry?.completionTokens).toBe(9);
      expect(telemetry?.tokensPerSec).toBe(Math.round((9 * 1000) / (telemetry?.latencyMs ?? 1)));
      expect(logs.some((line) => line.includes("provider=nebius") && line.includes("tok/s="))).toBe(true);
      expect(logs.join("\n")).not.toContain("MOCK-nebius-key");
    } finally {
      console.info = original;
    }
  });

  it("falls back to OpenAI only after a MOCK Nebius timeout", async () => {
    process.env.NEBIUS_API_KEY = "MOCK-nebius-key";
    process.env.NEBIUS_MODEL_ID = "MOCK-nebius-model";
    process.env.NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
    process.env.OPENAI_API_KEY = "MOCK-openai-key";
    process.env.OPENAI_MODEL = "MOCK-openai-model";
    const calls: string[] = [];

    const result = await giftScoutReply(
      { system: "Gift Scout", messages: [{ role: "user", content: "Write the bubble." }] },
      {
        timeoutMs: 30,
        fetchImpl: async (input, init) => {
          const url = String(input);
          calls.push(url);
          if (url.includes("tokenfactory")) {
            await new Promise((resolve, reject) => {
              const timer = setTimeout(resolve, 5_000);
              init?.signal?.addEventListener("abort", () => {
                clearTimeout(timer);
                const error = new Error("MOCK timeout");
                error.name = "TimeoutError";
                reject(error);
              });
            });
            throw new Error("Nebius should have timed out");
          }
          return jsonResponse("Three ideas under the budget. Text STOP if you want to leave.\n1. Wool socks, £12.00", 4, 6);
        }
      }
    );

    expect(calls.some((url) => url.includes("tokenfactory"))).toBe(true);
    expect(calls.some((url) => url.includes("api.openai.com"))).toBe(true);
    expect(result?.telemetry.provider).toBe("openai-fallback");
    expect(result?.telemetry.model).toBe("MOCK-openai-model");
    expect(result?.telemetry.promptTokens).toBe(4);
    expect(result?.telemetry.completionTokens).toBe(6);
    expect(result?.text).toContain("Wool socks");
  });

  it("does not call OpenAI when Nebius fails before the timeout", async () => {
    process.env.NEBIUS_API_KEY = "MOCK-nebius-key";
    process.env.NEBIUS_MODEL_ID = "MOCK-nebius-model";
    process.env.NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
    process.env.OPENAI_API_KEY = "MOCK-openai-key";
    process.env.OPENAI_MODEL = "MOCK-openai-model";
    const calls: string[] = [];
    const result = await giftScoutReply(
      { system: "Gift Scout", messages: [{ role: "user", content: "Write the bubble." }] },
      {
        fetchImpl: async (input) => {
          calls.push(String(input));
          return new Response("no", { status: 503 });
        }
      }
    );
    expect(result).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("tokenfactory");
  });

  it("keeps the 4 second Nebius budget", () => {
    expect(NEBIUS_REPLY_TIMEOUT_MS).toBe(4_000);
  });
});
