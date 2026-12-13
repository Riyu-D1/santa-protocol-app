import type { InboundProcessor } from "../messaging/jobs";
import type { InboundEvent } from "../messaging/types";
import type { ConversationEngine } from "./engine";
import type { EngineInboundMessage } from "./types";

/** Convert WS-B's normalised inbound event into the engine's deliberately small input. */
export function engineInputFromInboundEvent(event: InboundEvent): EngineInboundMessage {
  return {
    handle: event.senderHandle,
    text: event.text,
    providerMessageId: event.providerMessageId,
    // A group chat reference must never become the player's direct-chat route.
    chatRef: event.group ? undefined : event.chatRef,
    media: event.media
  };
}

/** Registration hook for `runMessagingJobs({ processInbound })` in WS-B's routes/job runner. */
export function createEngineInboundProcessor(engine: ConversationEngine): InboundProcessor {
  return async (event) => {
    await engine.handleInbound(engineInputFromInboundEvent(event));
  };
}
