import { createFakeMessagingProvider, type FakeMessagingProvider } from "./fake";
import { createLinqMessagingProvider } from "./linq";
import { messagingProviderName, type MessagingProvider, type MessagingProviderName } from "./provider";
import { createTwilioMessagingProvider } from "./twilio";

export * from "./provider";
export { createFakeMessagingProvider } from "./fake";
export type { FakeMessagingProvider } from "./fake";
export { createLinqMessagingProvider } from "./linq";
export { createTwilioMessagingProvider, verifyTwilioWebhookSignature } from "./twilio";

export function createMessagingProvider(name?: MessagingProviderName): MessagingProvider {
  const selected = name ?? messagingProviderName();
  if (selected === "twilio") return createTwilioMessagingProvider();
  if (selected === "fake") return createFakeMessagingProvider();
  return createLinqMessagingProvider();
}

let cachedProvider: MessagingProvider | undefined;
let cachedProviderName: MessagingProviderName | undefined;

export function getMessagingProvider(): MessagingProvider {
  const selected = messagingProviderName();
  if (!cachedProvider || cachedProviderName !== selected) {
    cachedProvider = createMessagingProvider(selected);
    cachedProviderName = selected;
  }
  return cachedProvider;
}

export function resetMessagingProviderForTest(): void {
  cachedProvider = undefined;
  cachedProviderName = undefined;
}

export function getFakeMessagingProvider(): FakeMessagingProvider {
  const provider = getMessagingProvider();
  if (provider.name !== "fake") throw new Error("Fake messaging inbox requires MESSAGING_PROVIDER=fake");
  return provider as FakeMessagingProvider;
}

// Final public-v1 messaging boundary. The legacy provider interface above is
// kept temporarily because the pre-existing conductor/outbox still consume it;
// new WS-B/WS-C code should use these exact final-spec contracts.
export type {
  MessagingProvider as FinalMessagingProvider,
  MessagingCapabilities as FinalMessagingCapabilities,
  MessagingProviderName as FinalMessagingProviderName,
  InboundEvent,
  InboundMedia,
  CreateGroupInput,
  CreateGroupResult,
  CreatePollInput,
  CreatePollResult,
  MessagingSendResult as FinalMessagingSendResult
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
