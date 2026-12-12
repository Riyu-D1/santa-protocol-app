import { describe, expect, it, vi } from "vitest";
import { sendSystemText } from "./system";

describe("[MOCK] narrow pre-game system text sender", () => {
  it("sends one plain-text reply with the inbound-based idempotency key", async () => {
    const sendMessage = vi.fn(async () => ({ messageId: "system-message-1" }));

    await expect(
      sendSystemText(
        {
          chatId: "dm-chat",
          text: "I couldn't find that game. Text JOIN to start your own.",
          idempotencyKey: "linq:inbound:msg-1:system:unknown-join"
        },
        { linq: { sendMessage } }
      )
    ).resolves.toEqual({ messageId: "system-message-1" });

    expect(sendMessage).toHaveBeenCalledWith("dm-chat", {
      parts: [{ type: "text", value: "I couldn't find that game. Text JOIN to start your own." }],
      idempotency_key: "linq:inbound:msg-1:system:unknown-join"
    });
  });

  it("refuses links so the pre-game path cannot bypass the first-message rule", async () => {
    const sendMessage = vi.fn(async () => ({ messageId: "unused" }));

    await expect(
      sendSystemText(
        { chatId: "dm-chat", text: "See https://example.com", idempotencyKey: "mock-key" },
        { linq: { sendMessage } }
      )
    ).rejects.toThrow("cannot contain links");
    await expect(
      sendSystemText(
        { chatId: "dm-chat", text: "See example.com/live", idempotencyKey: "mock-key" },
        { linq: { sendMessage } }
      )
    ).rejects.toThrow("cannot contain links");
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
