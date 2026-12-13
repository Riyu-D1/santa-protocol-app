import { randomUUID } from "node:crypto";
import { redactLogText } from "../../trust/logging";
import {
  MessagingWebhookError,
  maskHandle,
  normaliseHandle,
  type MessagingCapabilities,
  type MessagingProvider
} from "../types";

const capabilities: MessagingCapabilities = {
  groups: false,
  polls: false,
  effects: false,
  richCards: false,
  maxGroupSize: 0,
  perMinuteLimit: 1000,
  perDayLimit: 100000
};

export function createConsoleAdapter(): MessagingProvider {
  return {
    name: "console",
    capabilities,
    normaliseHandle,
    async sendText(to, text) {
      console.log("[messaging:console]", {
        to: maskHandle(to),
        text: process.env.NODE_ENV === "production" ? redactLogText(text) : text
      });
      return { providerMessageId: `console-${randomUUID()}`, chatRef: normaliseHandle(to) };
    },
    verifyWebhook() {
      throw new MessagingWebhookError("Console provider does not receive webhooks", "unsupported_provider", 400);
    }
  };
}
