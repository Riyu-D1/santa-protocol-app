import { loadEnv, type EnvSource } from "@/lib/config/env";
import { games } from "@/lib/db";
import type { DatabaseClient } from "@/lib/db/client";
import { randomGameCode, randomGameRefCode } from "@/lib/db/games";
import type { Game } from "@/lib/types/database";

export { isUniqueViolation } from "@/lib/db/errors";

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
  return randomGameCode();
}

export function randomRef(): string {
  return randomGameRefCode();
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

  return games.createUnique(
    {
      name: cleanDemoName(name),
      state: "OPEN",
      is_demo: true,
      currency: "usd",
      budget_minor: 0,
      rules_json: {}
    },
    options.client,
    {
      codeFactory: options.codeFactory ?? randomCode,
      refFactory: options.refFactory ?? randomRef
    }
  );
}
