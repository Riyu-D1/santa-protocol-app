import type { DatabaseClient } from "../db";
import type { OutboundIntent } from "../types";
import { send } from "./outbound";

export async function deliverIntents(
  intents: OutboundIntent[],
  options: { db?: DatabaseClient; outboundSend?: typeof send } = {}
): Promise<OutboundIntent[]> {
  for (const intent of intents) {
    await (options.outboundSend ?? send)(intent, { db: options.db });
  }
  return intents;
}
