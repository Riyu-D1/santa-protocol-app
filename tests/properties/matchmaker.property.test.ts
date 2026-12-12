/**
 * fast-check property tests for the real matchmaker (lib/agents/matchmaker).
 *
 * These exercise production code today — no reference implementation. The
 * spec requires: honour exclusions, no self-draw, complete bijection,
 * deterministic for a seed.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { NoValidDrawError, draw } from "../../lib/agents/matchmaker";

/** Exclusions forming a matching: each player appears in at most one pair,
 *  which guarantees a valid draw exists for n >= 4. */
function exclusionsArb(size: number) {
  return fc
    .array(fc.integer({ min: 0, max: size - 1 }), { minLength: 0, maxLength: size * 2 })
    .map((indices) => {
      const pairs: Array<{ player_a: string; player_b: string }> = [];
      const used = new Set<number>();
      for (let i = 0; i + 1 < indices.length; i += 2) {
        const a = indices[i];
        const b = indices[i + 1];
        if (a === b || used.has(a) || used.has(b)) continue;
        used.add(a);
        used.add(b);
        pairs.push({ player_a: `p${a}`, player_b: `p${b}` });
      }
      return pairs;
    });
}

const drawInputArb = fc
  .integer({ min: 4, max: 18 })
  .chain((size) =>
    fc.record({
      size: fc.constant(size),
      exclusions: exclusionsArb(size),
      seed: fc.string({ minLength: 1, maxLength: 24 })
    })
  );

function playersOfSize(size: number): string[] {
  return Array.from({ length: size }, (_, i) => `p${i}`);
}

describe("matchmaker property tests", () => {
  it("never assigns anyone to themselves", () => {
    fc.assert(
      fc.property(drawInputArb, ({ size, exclusions, seed }) => {
        const result = draw(playersOfSize(size), exclusions, seed);
        for (const pair of result.pairs) {
          expect(pair.giver).not.toBe(pair.receiver);
        }
      }),
      { numRuns: 200 }
    );
  });

  it("every player gives exactly once and receives exactly once", () => {
    fc.assert(
      fc.property(drawInputArb, ({ size, exclusions, seed }) => {
        const players = playersOfSize(size);
        const result = draw(players, exclusions, seed);
        expect(result.pairs).toHaveLength(players.length);
        const givers = new Set(result.pairs.map((p) => p.giver));
        const receivers = new Set(result.pairs.map((p) => p.receiver));
        expect(givers.size).toBe(players.length);
        expect(receivers.size).toBe(players.length);
        for (const player of players) {
          expect(givers.has(player)).toBe(true);
          expect(receivers.has(player)).toBe(true);
        }
      }),
      { numRuns: 200 }
    );
  });

  it("exclusions are never violated in either direction", () => {
    fc.assert(
      fc.property(drawInputArb, ({ size, exclusions, seed }) => {
        const result = draw(playersOfSize(size), exclusions, seed);
        const forbidden = new Set<string>();
        for (const exclusion of exclusions) {
          forbidden.add(`${exclusion.player_a}->${exclusion.player_b}`);
          forbidden.add(`${exclusion.player_b}->${exclusion.player_a}`);
        }
        for (const pair of result.pairs) {
          expect(forbidden.has(`${pair.giver}->${pair.receiver}`)).toBe(false);
        }
      }),
      { numRuns: 200 }
    );
  });

  it("the same seed always produces the same draw", () => {
    fc.assert(
      fc.property(drawInputArb, ({ size, exclusions, seed }) => {
        const players = playersOfSize(size);
        const first = draw(players, exclusions, seed);
        const second = draw(players, exclusions, seed);
        expect(second.pairs).toEqual(first.pairs);
        expect(second.seed).toBe(first.seed);
      }),
      { numRuns: 100 }
    );
  });

  it("impossible exclusion sets are rejected with NoValidDrawError", () => {
    // Everyone is excluded from everyone: no perfect matching can exist.
    const players = playersOfSize(4);
    const exclusions: Array<{ player_a: string; player_b: string }> = [];
    for (const a of players) {
      for (const b of players) {
        if (a < b) exclusions.push({ player_a: a, player_b: b });
      }
    }
    expect(() => draw(players, exclusions, "impossible")).toThrow(NoValidDrawError);
  });

  it("exclusions referencing unknown players are rejected", () => {
    expect(() =>
      draw(playersOfSize(4), [{ player_a: "p0", player_b: "ghost" }], "s")
    ).toThrow(NoValidDrawError);
  });

  it("fewer than 3 players is rejected (a 2-player draw is meaningless)", () => {
    expect(() => draw(["p0", "p1"], [], "s")).toThrow(NoValidDrawError);
    expect(() => draw(["p0"], [], "s")).toThrow(NoValidDrawError);
    expect(() => draw([], [], "s")).toThrow(NoValidDrawError);
  });

  it("three players is the minimum and always produces a rotation", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (seed) => {
        const result = draw(["p0", "p1", "p2"], [], seed);
        expect(result.pairs).toHaveLength(3);
        for (const pair of result.pairs) {
          expect(pair.giver).not.toBe(pair.receiver);
        }
      }),
      { numRuns: 50 }
    );
  });

  it("different seeds produce varying draws (distribution sanity)", () => {
    const players = playersOfSize(6);
    const seen = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const result = draw(players, [], `seed-${i}`);
      seen.add(JSON.stringify(result.pairs.map((p) => p.receiver)));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
