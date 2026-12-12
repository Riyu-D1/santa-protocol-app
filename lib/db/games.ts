import { randomBytes } from "node:crypto";
import {
  gameSchema,
  type Game,
  type GameInsert,
  type GameUpdate
} from "../types/database";
import type { GameState } from "../types/enums";
import { getDatabaseClient, type DatabaseClient } from "./client";
import { isUniqueViolation } from "./errors";
import { createTableHelper } from "./table-helper";

const base = createTableHelper<Game, GameInsert, GameUpdate>("games", gameSchema);

const GAME_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_UNIQUE_GAME_ATTEMPTS = 8;

export type UniqueGameInsert = Omit<GameInsert, "code" | "ref_code">;

export interface CreateUniqueGameOptions {
  codeFactory?: () => string;
  refFactory?: () => string;
  attempts?: number;
}

export function randomGameCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (byte) => GAME_CODE_ALPHABET[byte % GAME_CODE_ALPHABET.length]).join("");
}

export function randomGameRefCode(): string {
  return randomBytes(18).toString("base64url");
}

export async function createUniqueGame(
  input: UniqueGameInsert,
  client?: DatabaseClient,
  options: CreateUniqueGameOptions = {}
): Promise<Game> {
  const codeFactory = options.codeFactory ?? randomGameCode;
  const refFactory = options.refFactory ?? randomGameRefCode;
  const attempts = Math.max(1, options.attempts ?? DEFAULT_UNIQUE_GAME_ATTEMPTS);
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await base.create(
        {
          ...input,
          code: codeFactory(),
          ref_code: refFactory()
        },
        client
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Could not create a unique game");
}

export const games = {
  createUnique: createUniqueGame,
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
