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
