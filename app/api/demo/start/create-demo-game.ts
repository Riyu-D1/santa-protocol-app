import { randomBytes } from "node:crypto";
import { loadEnv, type EnvSource } from "@/lib/config/env";
import { games } from "@/lib/db";
import type { DatabaseClient } from "@/lib/db/client";
import type { Game } from "@/lib/types/database";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export type DemoControlCode =
  | "demo-off"
  | "not-demo"
  | "missing"
  | "bad-id"
  | "closed"
  | "part-a"
  | "db"
  | "no-token";

export class DemoControlError extends Error {
  constructor(readonly code: DemoControlCode) {
    super(code);
  }
}

export function cleanDemoName(input: unknown): string {
  if (typeof input !== "string") return "Demo round";
  const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : "Demo round";
}

export function randomCode(): string {
  const bytes = randomBytes(4);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

export function randomRef(): string {
  return randomBytes(18).toString("base64url");
}

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { code?: unknown; message?: unknown };
  if (String(record.code) === "23505") return true;
  return String(record.message ?? "").toLowerCase().includes("duplicate key");
}

export interface CreateDemoOptions {
  client?: DatabaseClient;
  envSource?: EnvSource;
  codeFactory?: () => string;
  refFactory?: () => string;
}

export async function createDemoGame(name: unknown, options: CreateDemoOptions = {}): Promise<Game> {
  const env = loadEnv(options.envSource);
  if (!env.DEMO_MODE) throw new DemoControlError("demo-off");

  const codeFactory = options.codeFactory ?? randomCode;
  const refFactory = options.refFactory ?? randomRef;
  let lastError: unknown;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await games.create(
        {
          code: codeFactory(),
          name: cleanDemoName(name),
          state: "OPEN",
          is_demo: true,
          currency: "usd",
          budget_minor: 0,
          rules_json: {},
          ref_code: refFactory()
        },
        options.client
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new DemoControlError("db");
}
