import { NotImplementedError, type Payment, type PaymentSucceededEvent } from "../../types";

export async function requestPot(gameId: string): Promise<Payment[]> {
  void gameId;
  throw new NotImplementedError("lib/agents/treasurer", "requestPot");
}

export async function onPaymentSucceeded(event: PaymentSucceededEvent): Promise<void> {
  void event;
  throw new NotImplementedError("lib/agents/treasurer", "onPaymentSucceeded");
}
