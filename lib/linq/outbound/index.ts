import { NotImplementedError, type OutboundIntent, type OutboundSendResult } from "../../types";

export async function send(intent: OutboundIntent, options?: unknown): Promise<OutboundSendResult> {
  void intent;
  void options;
  throw new NotImplementedError("lib/linq/outbound", "send");
}
