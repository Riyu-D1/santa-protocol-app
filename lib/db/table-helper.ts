import type { z } from "zod";
import { getDatabaseClient, type DatabaseClient } from "./client";

export interface TableHelper<Row extends { id: string }, Insert, Update> {
  create(input: Insert, client?: DatabaseClient): Promise<Row>;
  createMany(input: Insert[], client?: DatabaseClient): Promise<Row[]>;
  getById(id: string, client?: DatabaseClient): Promise<Row | null>;
  listByGame(gameId: string, client?: DatabaseClient): Promise<Row[]>;
  countByGame(gameId: string, client?: DatabaseClient): Promise<number>;
  update(id: string, patch: Update, client?: DatabaseClient): Promise<Row | null>;
}

export function createTableHelper<Row extends { id: string }, Insert, Update>(
  table: string,
  schema: z.ZodType<Row, z.ZodTypeDef, unknown>
): TableHelper<Row, Insert, Update> {
  const dbOrDefault = (client?: DatabaseClient) => client ?? getDatabaseClient();
  const parseRows = (rows: unknown[]) => rows.map((row) => schema.parse(row));

  return {
    async create(input, client) {
      const row = await dbOrDefault(client).insert(table, input as object);
      return schema.parse(row);
    },
    async createMany(input, client) {
      const rows = await dbOrDefault(client).insertMany(
        table,
        input.map((item) => item as object)
      );
      return parseRows(rows);
    },
    async getById(id, client) {
      const row = await dbOrDefault(client).selectById(table, id);
      return row === null ? null : schema.parse(row);
    },
    async listByGame(gameId, client) {
      const rows = await dbOrDefault(client).selectMany(table, {
        filters: [{ column: "game_id", operator: "eq", value: gameId }],
        orderBy: { column: "created_at", ascending: false }
      });
      return parseRows(rows);
    },
    async countByGame(gameId, client) {
      return dbOrDefault(client).count(table, [{ column: "game_id", operator: "eq", value: gameId }]);
    },
    async update(id, patch, client) {
      const row = await dbOrDefault(client).updateById(table, id, patch as object);
      return row === null ? null : schema.parse(row);
    }
  };
}
