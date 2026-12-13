import { describe, expect, it } from "vitest";
import { FakeDatabaseClient } from "../db/fake";
import { createConversationEngine } from "./engine";
import { PostgresConversationStore } from "./postgres-store";
import type { MessagingPort } from "./ports";

function messagingDouble() {
  const sent: Array<{ to: string; text: string; key: string }> = [];
  const messaging: MessagingPort = {
    capabilities: { groups: false, maxGroupSize: 0 },
    async sendDirect(message) {
      sent.push({ to: message.toHandle, text: message.text, key: message.idempotencyKey });
    },
    async broadcast(message) {
      for (const recipient of message.recipients ?? []) {
        sent.push({ to: recipient.handle, text: message.text, key: `${message.idempotencyKey}:${recipient.playerId}` });
      }
    }
  };
  return { sent, messaging };
}

let counter = 0;
function inbound(handle: string, text: string) {
  counter += 1;
  return { handle, text, providerMessageId: `pg-integration-${counter}`, receivedAt: "2026-12-12T12:00:00.000Z" };
}

describe("conversation engine over PostgresConversationStore persistence", () => {
  it("creates, joins, names and draws a game using database-backed state", async () => {
    const store = new PostgresConversationStore(new FakeDatabaseClient());
    const { sent, messaging } = messagingDouble();
    const engine = createConversationEngine({ store, messaging, appUrl: null });

    await engine.handleInbound(inbound("+15550000001", "JOIN"));
    await engine.handleInbound(inbound("+15550000001", "Harriet"));
    const games = await store.listHostedGames("+15550000001");
    expect(games).toHaveLength(1);
    const code = games[0].code;

    for (const [handle, name] of [["+15550000002", "Belle"], ["+15550000003", "Chris"]] as const) {
      await engine.handleInbound(inbound(handle, `JOIN ${code}`));
      await engine.handleInbound(inbound(handle, name));
    }

    await engine.handleInbound(inbound("+15550000001", "go ahead"));
    const drawn = await store.getGame(games[0].id);
    expect(drawn?.state).toBe("DRAWN");
    expect(await store.listAssignments(games[0].id)).toHaveLength(3);
    expect(sent.filter((message) => message.text.includes("You're buying for"))).toHaveLength(3);
  });

  it("replies again when a player repeats the same read-only command", async () => {
    const store = new PostgresConversationStore(new FakeDatabaseClient());
    const { sent, messaging } = messagingDouble();
    const engine = createConversationEngine({ store, messaging, appUrl: null });

    await engine.handleInbound(inbound("+15550000001", "JOIN"));
    await engine.handleInbound(inbound("+15550000001", "Harriet"));
    const before = sent.length;
    await engine.handleInbound(inbound("+15550000001", "STATUS"));
    await engine.handleInbound(inbound("+15550000001", "STATUS"));
    expect(sent.length).toBe(before + 2);
  });
});
