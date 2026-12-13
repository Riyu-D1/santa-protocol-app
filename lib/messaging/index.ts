// Public messaging boundary. Engine and routes consume only these
// provider-neutral contracts; concrete adapters are constructed by registry.ts.
export type {
  MessagingProvider,
  MessagingCapabilities,
  MessagingProviderName,
  InboundEvent,
  InboundMedia,
  CreateGroupInput,
  CreateGroupResult,
  CreatePollInput,
  CreatePollResult,
  MessagingSendResult
} from "./types";
export { normaliseHandle, maskHandle, MessagingWebhookError } from "./types";
export {
  createFinalMessagingProvider,
  finalMessagingProviderName,
  getFinalMessagingProvider,
  resetFinalMessagingProviderForTests
} from "./registry";
export { createConsoleAdapter } from "./adapters/console";
export { createFakeAdapter } from "./adapters/fake";
export { createLinqAdapter } from "./adapters/linq";
export { createTwilioAdapter } from "./adapters/twilio";
export { createMessenger } from "./messenger";
export type { Messenger, MessengerOptions } from "./messenger";
export { createDatabaseMessengerGuardian } from "./guardian";
export type { MessengerGuardian, MessengerGuardianInput, MessengerGuardianDecision } from "./guardian";
export { broadcast, createOutboxJob, dm, enqueueText, flushOutbox } from "./outbox";
export type { BroadcastInput, EnqueueTextInput, EnqueueTextResult } from "./outbox";
export { runMessagingJobs, inboundJobForEvent, createScheduledTaskHandler } from "./jobs";
export { createDatabaseMessagingStore } from "./store";
export type { InboundJob, MessagingStore, OutboxJob, ScheduledTask } from "./store";
