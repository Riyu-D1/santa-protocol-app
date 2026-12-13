import { createConsoleAdapter } from "./adapters/console";
import { createFakeAdapter } from "./adapters/fake";
import { createLinqAdapter } from "./adapters/linq";
import { createTwilioAdapter } from "./adapters/twilio";
import type { MessagingProvider, MessagingProviderName } from "./types";

export function finalMessagingProviderName(source: Record<string, string | undefined> = process.env): MessagingProviderName {
  const value = source.MESSAGING_PROVIDER?.trim().toLowerCase();
  if (!value) {
    // Console is the no-vendor development fallback only. In production a
    // missing provider must fail loudly rather than silently dropping texts.
    if ((source.NODE_ENV ?? process.env.NODE_ENV) === "production") {
      throw new Error("Missing required environment variable: MESSAGING_PROVIDER");
    }
    return "console";
  }
  if (value === "linq" || value === "twilio" || value === "fake" || value === "console") return value;
  throw new Error(`Unsupported MESSAGING_PROVIDER: ${value}`);
}

export function createFinalMessagingProvider(name = finalMessagingProviderName()): MessagingProvider {
  if (name === "linq") return createLinqAdapter();
  if (name === "twilio") return createTwilioAdapter();
  if (name === "fake") return createFakeAdapter();
  return createConsoleAdapter();
}

let cachedFinalProvider: MessagingProvider | undefined;
let cachedFinalName: MessagingProviderName | undefined;

export function getFinalMessagingProvider(): MessagingProvider {
  const name = finalMessagingProviderName();
  if (!cachedFinalProvider || cachedFinalName !== name) {
    cachedFinalProvider = createFinalMessagingProvider(name);
    cachedFinalName = name;
  }
  return cachedFinalProvider;
}

export function resetFinalMessagingProviderForTests(): void {
  cachedFinalProvider = undefined;
  cachedFinalName = undefined;
}
