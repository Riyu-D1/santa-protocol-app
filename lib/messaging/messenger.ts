import type { MessagingStore } from "./store";
import { broadcast, dm, type BroadcastInput, type EnqueueTextInput } from "./outbox";
import type { MessagingProvider } from "./types";

export interface Messenger {
  dm(input: Omit<EnqueueTextInput, "provider">): Promise<"inserted" | "duplicate">;
  broadcast(input: BroadcastInput): Promise<Array<"inserted" | "duplicate">>;
}

export function createMessenger(provider: MessagingProvider, store: MessagingStore): Messenger {
  return {
    dm(input) {
      return dm(store, { ...input, provider: provider.name });
    },
    broadcast(input) {
      return broadcast(store, provider, input);
    }
  };
}
