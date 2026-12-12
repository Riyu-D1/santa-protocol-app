import { beforeEach, describe, expect, it } from "vitest";
import { reply } from "../../../../lib/ai/reply";
import { clearTelemetry } from "../../../../lib/ai/telemetry";
import type { ChatClient } from "../../../../lib/ai/types";
import { GET } from "./route";

const recorded = {
  model: "MOCK/nebius-fast",
  usage: { prompt_tokens: 20, completion_tokens: 8 },
  content: "Right, you're in. Budget poll is up."
};

describe("GET /api/ai/telemetry", () => {
  beforeEach(() => clearTelemetry());

  it("is empty until a real reply is recorded", async () => {
    const response = GET(new Request("http://localhost/api/ai/telemetry"));
    await expect(response.json()).resolves.toEqual({ telemetry: [], badge: null });
  });

  it("returns the telemetry from the reply, not a fixed badge", async () => {
    const marks = [1_000, 1_180];
    let tick = 0;
    const nebius: ChatClient = {
      chat: {
        completions: {
          async create() {
            return {
              model: recorded.model,
              usage: recorded.usage,
              choices: [{ message: { content: recorded.content } }]
            };
          }
        }
      }
    };
    await reply(
      { system: "Short.", messages: [{ role: "user", content: "Joined." }] },
      {
        nebius,
        env: { NEBIUS_MODEL_ID: recorded.model },
        logger: () => undefined,
        now: () => marks[Math.min(tick++, marks.length - 1)] ?? 1_180
      }
    );

    const response = GET(new Request("http://localhost/api/ai/telemetry?n=1"));
    const body = (await response.json()) as {
      badge: string;
      telemetry: Array<{ promptTokens: number; completionTokens: number; tokensPerSec: number }>;
    };
    expect(body.telemetry).toHaveLength(1);
    expect(body.badge).toBe("MOCK/nebius-fast | 180 ms | 44.4 tok/s");
    expect(body.telemetry[0]).toMatchObject({ promptTokens: 20, completionTokens: 8, tokensPerSec: 44.4 });
  });
});
