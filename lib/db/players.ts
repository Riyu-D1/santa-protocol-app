import { playerSchema, type Player, type PlayerInsert, type PlayerUpdate } from "../types/database";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<Player, PlayerInsert, PlayerUpdate>("players", playerSchema);

export const players = {
  ...base,
  async getByGameAndHandle(gameId: string, handle: string, client?: DatabaseClient): Promise<Player | null> {
    const rows = await (client ?? getDatabaseClient()).selectMany("players", {
      filters: [
        { column: "game_id", operator: "eq", value: gameId },
        { column: "handle", operator: "eq", value: handle }
      ],
      limit: 1
    });
    return rows.length === 0 ? null : playerSchema.parse(rows[0]);
  }
};
