import { NotImplementedError, type OutboundIntent, type OutboundSendResult } from "../../types";

export async function send(intent: OutboundIntent): Promise<OutboundSendResult> {
  void intent;
  throw new NotImplementedError("lib/linq/outbound", "send");
}
