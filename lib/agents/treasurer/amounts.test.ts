import { describe, expect, it } from "vitest";
import { LINQ_USD_MIN_MINOR, resolvePerPlayerCap, splitPot } from "./amounts";
import { messageWithinTone, potReminderText, potRequestText } from "./copy";
import { TreasurerError } from "./errors";

describe("pot amount maths", () => {
  it("splits a budget into shares that differ by at most one minor unit", () => {
    expect(splitPot({ budgetMinor: 100, playerCount: 3, perPlayerCapMinor: 100 })).toEqual({
      shares: [34, 33, 33],
      totalMinor: 100,
      unallocatedMinor: 0
    });
  });

  it("keeps each share inside the per-player cap and the total inside the budget", () => {
    const split = splitPot({ budgetMinor: 100, playerCount: 3, perPlayerCapMinor: 30 });
    expect(split.shares).toEqual([30, 30, 30]);
    expect(split.totalMinor).toBe(90);
    expect(split.unallocatedMinor).toBe(10);
    expect(split.totalMinor).toBeLessThanOrEqual(100);
  });

  it("holds the cap and the budget across a grid of inputs", () => {
    for (let budget = 0; budget <= 400; budget += 9) {
      for (let players = 1; players <= 7; players += 1) {
        for (const cap of [0, 1, LINQ_USD_MIN_MINOR, budget, budget + 20]) {
          const split = splitPot({ budgetMinor: budget, playerCount: players, perPlayerCapMinor: cap });
          expect(split.shares).toHaveLength(players);
          expect(split.totalMinor).toBe(split.shares.reduce((sum, share) => sum + share, 0));
          expect(split.totalMinor).toBeLessThanOrEqual(budget);
          expect(split.unallocatedMinor).toBe(budget - split.totalMinor);
          const highest = Math.max(...split.shares);
          const lowest = Math.min(...split.shares);
          expect(highest - lowest).toBeLessThanOrEqual(1);
          for (const share of split.shares) {
            expect(share).toBeGreaterThanOrEqual(0);
            expect(share).toBeLessThanOrEqual(cap);
          }
        }
      }
    }
  });

  it("rejects amounts that are not minor-unit integers", () => {
    expect(() => splitPot({ budgetMinor: 1.5, playerCount: 1, perPlayerCapMinor: 1 })).toThrow(TreasurerError);
    expect(() => splitPot({ budgetMinor: -1, playerCount: 1, perPlayerCapMinor: 0 })).toThrow(TreasurerError);
  });

  it("uses the game budget as the cap when rules omit one", () => {
    expect(resolvePerPlayerCap(2500, {})).toBe(2500);
    expect(resolvePerPlayerCap(2500, { per_player_cap_minor: 400 })).toBe(400);
    expect(() => resolvePerPlayerCap(2500, { per_player_cap_minor: "400" })).toThrow(TreasurerError);
  });
});

describe("pot message tone", () => {
  it("keeps the request and the single reminder inside the iMessage rules", () => {
    for (const demo of [false, true]) {
      const request = potRequestText(1250, "usd", demo);
      const reminder = potReminderText(demo);
      expect(messageWithinTone(request)).toBe(true);
      expect(messageWithinTone(reminder)).toBe(true);
      expect(request).toContain("STOP");
      expect(reminder).toContain("STOP");
      expect(request.includes("**")).toBe(false);
    }
    expect(potRequestText(1250, "usd", true)).toContain("MOCK");
    expect(potRequestText(1250, "usd", true).toLowerCase()).not.toContain("apple pay");
    expect(potRequestText(1250, "usd", false)).not.toContain("MOCK");
  });
});
