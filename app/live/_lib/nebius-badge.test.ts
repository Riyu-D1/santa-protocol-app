import { describe, expect, it } from "vitest";
import { formatBadgeReading, mockFeedFromReplies, readingFromTelemetry } from "./nebius-badge";

describe("Nebius badge feed", () => {
  it("reads the newest telemetry reply and derives tok/s from token counts", () => {
    const reading = readingFromTelemetry([
      {
        provider: "nebius",
        model: "example/model",
        latencyMs: 500,
        completionTokens: 25,
        promptTokens: 10,
        at: "2026-12-12T10:05:00.000Z"
      },
      { model: "older/model", latencyMs: 900, tokensPerSec: 10, at: "2026-12-12T10:00:00.000Z" }
    ]);
    expect(reading?.mock).toBe(false);
    expect(formatBadgeReading(reading!)).toBe("example/model | 500 ms | 50 tok/s");
  });

  it("accepts the snake_case badge payload", () => {
    const reading = readingFromTelemetry({
      telemetry: [{ model: "example/model", latency_ms: 120, tokens_per_sec: 40.5 }]
    });
    expect(formatBadgeReading(reading!)).toBe("example/model | 120 ms | 40.5 tok/s");
  });

  it("keeps the stand-in feed labelled MOCK and moves with each new reply", () => {
    const first = mockFeedFromReplies([{ id: "a", at: "2026-12-12T10:01:00.000Z" }]);
    const next = mockFeedFromReplies([
      { id: "b", at: "2026-12-12T10:06:00.000Z" },
      { id: "a", at: "2026-12-12T10:01:00.000Z" }
    ]);
    expect(first[0]?.mock).toBe(true);
    expect(formatBadgeReading(first[0]!)).toBe("MOCK | — ms | — tok/s");
    expect(next[0]?.at).toBe("2026-12-12T10:06:00.000Z");
    expect(next[0]?.at).not.toBe(first[0]?.at);
  });

  it("ignores a telemetry payload that is only the MOCK label", () => {
    expect(readingFromTelemetry([{ model: "MOCK", latencyMs: 1, tokensPerSec: 1 }])).toBeNull();
  });
});
