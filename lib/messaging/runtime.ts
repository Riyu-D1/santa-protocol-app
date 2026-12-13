import { getDatabaseClient, type DatabaseClient } from "../db/client";
import { getFinalMessagingProvider } from "./registry";
import { createDatabaseMessagingStore, type ConditionalDatabaseClient, type MessagingStore } from "./store";
import type { MessagingProvider } from "./types";

export interface MessagingRuntime {
  provider: MessagingProvider;
  store: MessagingStore;
}

let cached: MessagingRuntime | undefined;

export function getMessagingRuntime(): MessagingRuntime {
  if (!cached) {
    cached = {
      provider: getFinalMessagingProvider(),
      store: createDatabaseMessagingStore(getDatabaseClient() as ConditionalDatabaseClient)
    };
  }
  return cached;
}

export function createMessagingRuntime(store: MessagingStore, provider: MessagingProvider): MessagingRuntime {
  return { store, provider };
}

export function resetMessagingRuntimeForTests(): void {
  cached = undefined;
}

export type { DatabaseClient };
