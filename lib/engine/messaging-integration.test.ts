import { describe, expect, it } from "vitest";
import { FakeDatabaseClient } from "../db/fake";
import { createFakeAdapter } from "../messaging/adapters/fake";
import { createMessenger } from "../messaging/messenger";
import { flushOutbox } from "../messaging/outbox";
import { createDatabaseMessagingStore } from "../messaging/store";
import { createConversationEngine } from "./engine";
import { createMessengerMessagingPort } from "./messaging-adapter";
import { PostgresConversationStore } from "./postgres-store";

const allowGuardian = async (input: { text: string }) => ({ verdict: "allow" as const, text: input.text });

function world() {
  const db = new FakeDatabaseClient();
  const conversationStore = new PostgresConversationStore(db);
  const messagingStore = createDatabaseMessagingStore(db);
  const provider = createFakeAdapter({ env: {}, groups: false });
  const messenger = createMessenger(provider, messagingStore, { guardian: allowGuardian });
  const engine = createConversationEngine({
    store: conversationStore,
    messaging: createMessengerMessagingPort(messenger, provider),
    appUrl: null
  });
  return { db, conversationStore, messagingStore, provider, engine };
}

let counter = 0;
function inbound(handle: string, text: string) {
  counter += 1;
  return { handle, text, providerMessageId: `ws-integration-${counter}`, receivedAt: "2026-12-12T12:00:00.000Z" };
}

describe("WS-B/WS-C production-path integration over one fake database", () => {
  it("sends the final STOP confirmation through the durable outbox despite suppression", async () => {
    const { messagingStore, provider, engine } = world();
    await engine.handleInbound(inbound("+15550000001", "STOP"));

    const now = new Date(Date.now() + 1_000);
    const result = await flushOutbox({ store: messagingStore, providers: { default: provider }, now: () => now });

    expect(result.sent).toBe(1);
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0].text).toContain("opted out");
  });

  it("gives repeated read-only commands distinct durable idempotency keys", async () => {
    const { messagingStore, engine } = world();
    await engine.handleInbound(inbound("+15550000001", "JOIN"));
    await engine.handleInbound(inbound("+15550000001", "Harriet"));
    const dueAt = new Date(Date.now() + 60_000);
    const before = (await messagingStore.listDueOutbox(dueAt, 50)).map((job) => job.idempotencyKey);
    await engine.handleInbound(inbound("+15550000001", "STATUS"));
    await engine.handleInbound(inbound("+15550000001", "STATUS"));

    const after = (await messagingStore.listDueOutbox(dueAt, 50)).map((job) => job.idempotencyKey);
    const added = after.filter((key) => !before.includes(key));
    expect(added).toHaveLength(2);
    expect(new Set(added).size).toBe(2);
  });
});
