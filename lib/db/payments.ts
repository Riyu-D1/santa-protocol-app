import { paymentSchema, type Payment, type PaymentInsert, type PaymentUpdate } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<Payment, PaymentInsert, PaymentUpdate>("payments", paymentSchema);

export const payments = {
  ...base,
  async listByPlayer(gameId: string, playerId: string, client?: DatabaseClient): Promise<Payment[]> {
    const rows = await (client ?? getDatabaseClient()).selectMany("payments", {
      filters: [
        { column: "game_id", operator: "eq", value: gameId },
        { column: "player_id", operator: "eq", value: playerId }
      ],
      orderBy: { column: "created_at", ascending: false }
    });
    return rows.map((row) => paymentSchema.parse(row));
  },
  async getByLinqPaymentRequestId(linqPaymentRequestId: string, client?: DatabaseClient): Promise<Payment | null> {
    const row = await (client ?? getDatabaseClient()).selectOneBy(
      "payments",
      "linq_payment_request_id",
      linqPaymentRequestId
    );
    return row === null ? null : paymentSchema.parse(row);
  }
};
