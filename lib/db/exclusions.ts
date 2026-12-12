import { exclusionSchema, type Exclusion, type ExclusionInsert, type ExclusionUpdate } from "../types/database";
import { createTableHelper } from "./table-helper";
import type { DatabaseClient } from "./client";

const base = createTableHelper<Exclusion, ExclusionInsert, ExclusionUpdate>("exclusions", exclusionSchema);

function canonicalPair(playerA: string, playerB: string): [string, string] {
  return playerA < playerB ? [playerA, playerB] : [playerB, playerA];
}

export const exclusions = {
  ...base,
  async create(input: ExclusionInsert, client?: DatabaseClient): Promise<Exclusion> {
    const [playerA, playerB] = canonicalPair(input.player_a, input.player_b);
    return base.create({ ...input, player_a: playerA, player_b: playerB }, client);
  }
};
