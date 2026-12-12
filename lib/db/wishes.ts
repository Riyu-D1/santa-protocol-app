import { wishSchema, type Wish, type WishInsert, type WishUpdate } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<Wish, WishInsert, WishUpdate>("wishes", wishSchema);

export const wishes = {
  ...base,
  async listByPlayer(playerId: string, client?: DatabaseClient): Promise<Wish[]> {
    const rows = await (client ?? getDatabaseClient()).selectMany("wishes", {
      filters: [{ column: "player_id", operator: "eq", value: playerId }],
      orderBy: { column: "created_at", ascending: false }
    });
    return rows.map((row) => wishSchema.parse(row));
  }
};
