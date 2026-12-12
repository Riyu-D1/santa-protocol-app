import { TreasurerError } from "./errors";

/** Linq rejects usd payment requests below 50 minor units. */
export const LINQ_USD_MIN_MINOR = 50;

export interface PotSplitInput {
  budgetMinor: number;
  playerCount: number;
  perPlayerCapMinor: number;
}

export interface PotSplit {
  shares: number[];
  totalMinor: number;
  unallocatedMinor: number;
}

function assertMinor(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TreasurerError("AMOUNT_INVALID", `${name} must be a non-negative integer in minor units`);
  }
}

/**
 * Split a game budget into per-player shares.
 * Shares differ by at most one minor unit unless the per-player cap binds,
 * each share is at most the cap, and the total never exceeds the budget.
 */
export function splitPot(input: PotSplitInput): PotSplit {
  assertMinor("budgetMinor", input.budgetMinor);
  assertMinor("perPlayerCapMinor", input.perPlayerCapMinor);
  if (!Number.isSafeInteger(input.playerCount) || input.playerCount < 0) {
    throw new TreasurerError("AMOUNT_INVALID", "playerCount must be a non-negative integer");
  }
  if (input.playerCount === 0) {
    return { shares: [], totalMinor: 0, unallocatedMinor: input.budgetMinor };
  }

  const base = Math.floor(input.budgetMinor / input.playerCount);
  const remainder = input.budgetMinor % input.playerCount;
  const shares: number[] = [];
  let total = 0;
  for (let index = 0; index < input.playerCount; index += 1) {
    const raw = base + (index < remainder ? 1 : 0);
    const share = Math.min(raw, input.perPlayerCapMinor, input.budgetMinor - total);
    shares.push(share);
    total += share;
  }
  return { shares, totalMinor: total, unallocatedMinor: input.budgetMinor - total };
}

export function resolvePerPlayerCap(budgetMinor: number, rules: Record<string, unknown>): number {
  assertMinor("budgetMinor", budgetMinor);
  if (!Object.prototype.hasOwnProperty.call(rules, "per_player_cap_minor")) return budgetMinor;
  const raw = rules.per_player_cap_minor;
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) {
    throw new TreasurerError(
      "CAP_INVALID",
      "rules_json.per_player_cap_minor must be a non-negative integer"
    );
  }
  return raw;
}

export function formatMinor(amountMinor: number, currency: string): string {
  const sign = amountMinor < 0 ? "-" : "";
  const absolute = Math.abs(amountMinor);
  const major = Math.floor(absolute / 100);
  const minor = absolute % 100;
  return `${sign}${major}.${minor.toString().padStart(2, "0")} ${currency.toUpperCase()}`;
}
