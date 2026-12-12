import {
  gameSchema,
  type Game,
  type GameInsert,
  type GameUpdate
} from "../types/database";
import type { GameState } from "../types/enums";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<Game, GameInsert, GameUpdate>("games", gameSchema);

export const games = {
  ...base,
  async getByCode(code: string, client?: DatabaseClient): Promise<Game | null> {
    const row = await (client ?? getDatabaseClient()).selectOneBy("games", "code", code);
    return row === null ? null : gameSchema.parse(row);
  },
  async getByRefCode(refCode: string, client?: DatabaseClient): Promise<Game | null> {
    const row = await (client ?? getDatabaseClient()).selectOneBy("games", "ref_code", refCode);
    return row === null ? null : gameSchema.parse(row);
  },
  async listByState(state: GameState, client?: DatabaseClient): Promise<Game[]> {
    const rows = await (client ?? getDatabaseClient()).selectMany("games", {
      filters: [{ column: "state", operator: "eq", value: state }],
      orderBy: { column: "created_at", ascending: false }
    });
    return rows.map((row) => gameSchema.parse(row));
  },
  async listReferred(client?: DatabaseClient): Promise<Game[]> {
    const rows = await (client ?? getDatabaseClient()).selectMany("games", {
      filters: [{ column: "referred_by_game_id", operator: "not_null", value: null }],
      orderBy: { column: "created_at", ascending: false }
    });
    return rows.map((row) => gameSchema.parse(row));
  }
};
