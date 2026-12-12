import type { Payment, PaymentPurpose, PaymentStatus } from "../../types";

export const MOCK_PAYMENT_PREFIX = "MOCK:";

export interface PaymentView {
  id: string;
  game_id: string;
  player_id: string;
  purpose: PaymentPurpose;
  amount_minor: number;
  currency: string;
  status: PaymentStatus;
  label: "MOCK" | null;
  demo_mode: boolean;
  money_moved: boolean;
  checkout_url: string | null;
  card_message_id: string | null;
}

export function mockPaymentRequestId(gameId: string, playerId: string): string {
  return `${MOCK_PAYMENT_PREFIX}${gameId}:${playerId}`;
}

export function isMockPayment(payment: Pick<Payment, "linq_payment_request_id">): boolean {
  return (payment.linq_payment_request_id ?? "").startsWith(MOCK_PAYMENT_PREFIX);
}

/** UI-facing payment. Demo rows stay labelled MOCK and never claim money moved. */
export function toPaymentView(payment: Payment): PaymentView {
  const mock = isMockPayment(payment);
  return {
    id: payment.id,
    game_id: payment.game_id,
    player_id: payment.player_id,
    purpose: payment.purpose,
    amount_minor: payment.amount_minor,
    currency: payment.currency,
    status: payment.status,
    label: mock ? "MOCK" : null,
    demo_mode: mock,
    money_moved: mock ? false : payment.status === "succeeded" && payment.amount_minor > 0,
    checkout_url: mock ? null : payment.checkout_url,
    card_message_id: payment.card_message_id
  };
}
