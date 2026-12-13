import { createDatabaseMessengerGuardian, type MessengerGuardian } from "./guardian";
import type { MessagingStore } from "./store";
import { broadcast, dm, enqueueGroupCreate, type BroadcastInput, type CreateGroupJobInput, type EnqueueTextInput, type EnqueueTextResult } from "./outbox";
import type { MessagingProvider } from "./types";

export interface Messenger {
  dm(input: Omit<EnqueueTextInput, "provider" | "guardian">): Promise<EnqueueTextResult>;
  broadcast(input: Omit<BroadcastInput, "guardian">): Promise<EnqueueTextResult[]>;
  createGroup(input: Omit<CreateGroupJobInput, "guardian">): Promise<EnqueueTextResult>;
}

export interface MessengerOptions {
  /** Override in tests/rehearsal. Production defaults to the fail-closed database Guardian. */
  guardian?: MessengerGuardian;
}

export function createMessenger(provider: MessagingProvider, store: MessagingStore, options: MessengerOptions = {}): Messenger {
  const guardian = options.guardian ?? createDatabaseMessengerGuardian();
  return {
    dm(input) {
      return dm(store, { ...input, provider: provider.name, guardian });
    },
    broadcast(input) {
      return broadcast(store, provider, { ...input, guardian });
    },
    createGroup(input) {
      return enqueueGroupCreate(store, provider, { ...input, guardian });
    }
  };
}
