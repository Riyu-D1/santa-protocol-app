import { afterEach, describe, expect, it, vi } from "vitest";
import { getFakeMessagingProvider, resetMessagingProviderForTest } from "@/lib/messaging";
import { DELETE, GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  resetMessagingProviderForTest();
});

describe("[MOCK] fake messaging inbox route", () => {
  it("exposes and clears fake provider sends when fake is selected", async () => {
    vi.stubEnv("MESSAGING_PROVIDER", "fake");
    const provider = getFakeMessagingProvider();
    await provider.sendDirect({
      gameId: "game-1",
      to: "+15550000001",
      parts: [{ type: "text", value: "hello" }],
      idempotencyKey: "fake-key"
    });

    const response = await GET(new Request("https://example.test/api/messaging/fake-inbox"));
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; messages: Array<{ text: string }> };
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].text).toBe("hello");

    const cleared = await DELETE(new Request("https://example.test/api/messaging/fake-inbox", { method: "DELETE" }));
    expect(cleared.status).toBe(200);
    expect(provider.sent).toHaveLength(0);
  });

  it("is unavailable when another provider is selected", async () => {
    vi.stubEnv("MESSAGING_PROVIDER", "linq");
    const response = await GET(new Request("https://example.test/api/messaging/fake-inbox"));
    expect(response.status).toBe(404);
  });
});
