import { describe, expect, it, vi } from "vitest";
import { createEngineInboundProcessor, engineInputFromInboundEvent, type ConversationEngine } from "../../engine";
import type { MessagingStore, ScheduledTask } from "../../messaging/store";
import type { InboundEvent } from "../../messaging/types";
import { createConversationScheduledTaskHandlers, createMessagingSchedulerPort } from "./messaging-runtime";

function inboundEvent(overrides: Partial<InboundEvent> = {}): InboundEvent {
  return {
    type: "message.received",
    provider: "fake",
    providerEventId: "event-1",
    providerMessageId: "message-1",
    group: false,
    chatRef: "dm-chat-1",
    senderHandle: "+15550000001",
    text: "JOIN",
    media: [],
    ...overrides
  };
}

describe("conversation messaging runtime integration", () => {
  it("maps direct InboundEvent chat refs but never stores group refs as DM routes", () => {
    expect(engineInputFromInboundEvent(inboundEvent()).chatRef).toBe("dm-chat-1");
    expect(engineInputFromInboundEvent(inboundEvent({ group: true, chatRef: "group-1" })).chatRef).toBeUndefined();
  });

  it("registers the engine as the runMessagingJobs InboundEvent processor", async () => {
    const engine = { handleInbound: vi.fn(async () => ({ handled: true, intent: "join" as const, actions: [] })) } as unknown as ConversationEngine;
    const processor = createEngineInboundProcessor(engine);
    await processor(inboundEvent(), {} as never);
    expect(engine.handleInbound).toHaveBeenCalledWith(expect.objectContaining({
      handle: "+15550000001",
      text: "JOIN",
      providerMessageId: "message-1",
      chatRef: "dm-chat-1"
    }));
  });

  it("persists engine nudges through WS-B scheduled tasks with atomic dedupe keys", async () => {
    const inserted: ScheduledTask[] = [];
    const store = {
      insertScheduledTask: vi.fn(async (task: ScheduledTask) => {
        inserted.push(task);
        return "inserted" as const;
      })
    } as unknown as MessagingStore;
    await createMessagingSchedulerPort(store).schedule({
      gameId: "game-1",
      kind: "unnamed-player-nudge",
      runAt: "2026-12-13T01:00:00.000Z",
      dedupeKey: "nudge:game-1:p1",
      playerId: "p1"
    });
    expect(inserted[0]).toEqual(expect.objectContaining({
      gameId: "game-1",
      kind: "unnamed-player-nudge",
      dedupeKey: "nudge:game-1:p1",
      payload: { playerId: "p1" }
    }));
  });

  it("routes WS-B scheduled tasks back into the engine by kind", async () => {
    const engine = { handleScheduledTask: vi.fn(async () => ({ handled: true, intent: "status" as const, actions: [] })) } as unknown as ConversationEngine;
    const handlers = createConversationScheduledTaskHandlers(engine);
    await handlers["auto-finish"]({
      id: "task-1",
      gameId: "game-1",
      kind: "auto-finish",
      runAt: "2026-12-13T01:00:00.000Z",
      status: "queued",
      dedupeKey: "finish:game-1",
      payload: {},
      attempts: 0,
      createdAt: "",
      updatedAt: ""
    });
    expect(engine.handleScheduledTask).toHaveBeenCalledWith(expect.objectContaining({
      gameId: "game-1",
      kind: "auto-finish",
      dedupeKey: "finish:game-1"
    }));
  });
});
