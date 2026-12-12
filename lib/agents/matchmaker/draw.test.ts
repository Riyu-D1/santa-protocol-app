import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { draw, NO_VALID_DRAW, NoValidDrawError, type DrawExclusion } from './index';

function exclusionKey(first: string, second: string): string {
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

function normaliseExclusion(pair: DrawExclusion): readonly [string, string] {
  return [pair.player_a, pair.player_b] as const;
}

function expectValidDraw(
  result: ReturnType<typeof draw>,
  players: readonly string[],
  exclusions: readonly DrawExclusion[] = [],
): void {
  expect(result.pairs).toHaveLength(players.length);
  expect([...result.pairs.map((pair) => pair.giver)].sort()).toEqual([...players].sort());
  expect([...result.pairs.map((pair) => pair.receiver)].sort()).toEqual([...players].sort());

  const excluded = new Set(exclusions.map((pair) => {
    const [first, second] = normaliseExclusion(pair);
    return exclusionKey(first, second);
  }));
  for (const pair of result.pairs) {
    expect(pair.receiver).not.toBe(pair.giver);
    expect(excluded.has(exclusionKey(pair.giver, pair.receiver))).toBe(false);
  }
}

function expectNoValidDraw(call: () => unknown): void {
  try {
    call();
    expect.unreachable('expected draw to throw');
  } catch (error) {
    expect(error).toBeInstanceOf(NoValidDrawError);
    expect((error as NoValidDrawError).code).toBe(NO_VALID_DRAW);
  }
}

describe('matchmaker draw', () => {
  test('two players draw each other', () => {
    const result = draw(['a', 'b'], [], 'seed-two');
    expect(result.pairs).toEqual([
      { giver: 'a', receiver: 'b' },
      { giver: 'b', receiver: 'a' },
    ]);
    expect(result.seed).toBe('seed-two');
  });

  test('returns pairs in input player order', () => {
    const players = ['zoe', 'amy', 'max', 'bea'];
    const result = draw(players, [], 'ordered');
    expect(result.pairs.map((pair) => pair.giver)).toEqual(players);
  });

  test('produces a complete valid draw for five players', () => {
    const players = ['a', 'b', 'c', 'd', 'e'];
    expectValidDraw(draw(players, [], 'five'), players);
  });

  test('is deterministic for the same seed', () => {
    const players = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(draw(players, [], 'same-seed')).toEqual(draw(players, [], 'same-seed'));
  });

  test('different seeds still produce valid draws', () => {
    const players = ['a', 'b', 'c', 'd', 'e', 'f'];
    expectValidDraw(draw(players, [], 'seed-one'), players);
    expectValidDraw(draw(players, [], 'seed-two'), players);
  });

  test('honours an exclusion in either direction', () => {
    const players = ['a', 'b', 'c', 'd'];
    const exclusions: DrawExclusion[] = [{ player_a: 'a', player_b: 'b' }];
    const result = draw(players, exclusions, 'exclusion');
    expectValidDraw(result, players, exclusions);
    expect(result.pairs).not.toContainEqual({ giver: 'a', receiver: 'b' });
    expect(result.pairs).not.toContainEqual({ giver: 'b', receiver: 'a' });
  });

  test('accepts shared contract object exclusions', () => {
    const players = ['a', 'b', 'c', 'd'];
    const exclusions: DrawExclusion[] = [{ player_a: 'a', player_b: 'c' }];
    expectValidDraw(draw(players, exclusions, 'object-camel'), players, exclusions);
  });

  test('accepts snake-case exclusions in either symmetric direction', () => {
    const players = ['a', 'b', 'c', 'd'];
    const exclusions: DrawExclusion[] = [{ player_a: 'b', player_b: 'd' }];
    expectValidDraw(draw(players, exclusions, 'object-snake'), players, exclusions);
  });

  test('throws NO_VALID_DRAW for one player', () => {
    expectNoValidDraw(() => draw(['solo'], [], 'solo'));
  });

  test('throws NO_VALID_DRAW for zero players', () => {
    expectNoValidDraw(() => draw([], [], 'empty'));
  });

  test('throws NO_VALID_DRAW when two people mutually exclude each other', () => {
    expectNoValidDraw(() => draw(['a', 'b'], [{ player_a: 'a', player_b: 'b' }], 'impossible-two'));
  });

  test('throws NO_VALID_DRAW for a three-player draw made impossible by one exclusion', () => {
    expectNoValidDraw(() => draw(['a', 'b', 'c'], [{ player_a: 'a', player_b: 'b' }], 'impossible-three'));
  });

  test('throws NO_VALID_DRAW when a player excludes every possible receiver', () => {
    expectNoValidDraw(() =>
      draw(
        ['a', 'b', 'c', 'd'],
        [
          { player_a: 'a', player_b: 'b' },
          { player_a: 'a', player_b: 'c' },
          { player_a: 'a', player_b: 'd' },
        ],
        'excluded-all',
      ),
    );
  });

  test('throws NO_VALID_DRAW for duplicate players', () => {
    expectNoValidDraw(() => draw(['a', 'a', 'b'], [], 'duplicate'));
  });

  test('throws NO_VALID_DRAW for an exclusion outside the player set', () => {
    expectNoValidDraw(() => draw(['a', 'b', 'c'], [{ player_a: 'a', player_b: 'missing' }], 'unknown'));
  });

  test('throws NO_VALID_DRAW for a self-exclusion input', () => {
    expectNoValidDraw(() => draw(['a', 'b', 'c'], [{ player_a: 'a', player_b: 'a' }], 'self-exclusion'));
  });

  test('throws NO_VALID_DRAW above the supported 31-player size', () => {
    const players = Array.from({ length: 32 }, (_, index) => `p${index}`);
    expectNoValidDraw(() => draw(players, [], 'too-large'));
  });

  test('guaranteed fallback solves a dense 31-player cycle constraint', () => {
    const players = Array.from({ length: 31 }, (_, index) => `p${index}`);
    const cycleEdges = new Set(
      players.map((player, index) => exclusionKey(player, players[(index + 1) % players.length])),
    );
    const exclusions: DrawExclusion[] = [];
    for (let first = 0; first < players.length; first += 1) {
      for (let second = first + 1; second < players.length; second += 1) {
        if (!cycleEdges.has(exclusionKey(players[first], players[second]))) {
          exclusions.push({ player_a: players[first], player_b: players[second] });
        }
      }
    }
    const result = draw(players, exclusions, 'dense-cycle');
    expectValidDraw(result, players, exclusions);
  }, 10_000);

  test('uses a generated seed when none is supplied', () => {
    const result = draw(['a', 'b', 'c'], []);
    expect(typeof result.seed).toBe('string');
    expect(result.seed.length).toBeGreaterThan(0);
    expectValidDraw(result, ['a', 'b', 'c']);
  });
});

describe('matchmaker property tests', () => {
  const playerId = fc.stringMatching(/^[a-z][a-z0-9]{2,7}$/);

  test('property: random valid inputs without exclusions always produce complete valid draws', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(playerId, { minLength: 2, maxLength: 20 }),
        fc.string({ minLength: 1, maxLength: 24 }),
        (players, seed) => {
          expectValidDraw(draw(players, [], seed), players);
        },
      ),
      { numRuns: 50 },
    );
  });

  test('property: random compatible exclusions are always honoured', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(playerId, { minLength: 4, maxLength: 12 }),
        fc.integer({ min: 0, max: 3 }),
        fc.string({ minLength: 1, maxLength: 24 }),
        (players, extraExclusions, seed) => {
          const cycleEdges = new Set(
            players.map((player, index) => exclusionKey(player, players[(index + 1) % players.length])),
          );
          const candidates: DrawExclusion[] = [];
          for (let first = 0; first < players.length; first += 1) {
            for (let second = first + 1; second < players.length; second += 1) {
              if (!cycleEdges.has(exclusionKey(players[first], players[second]))) {
                candidates.push({ player_a: players[first], player_b: players[second] });
              }
            }
          }
          const exclusions = candidates.slice(0, extraExclusions);
          expectValidDraw(draw(players, exclusions, seed), players, exclusions);
        },
      ),
      { numRuns: 50 },
    );
  });

  test('property: the same random input and seed is always deterministic', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(playerId, { minLength: 2, maxLength: 15 }),
        fc.string({ minLength: 1, maxLength: 24 }),
        (players, seed) => {
          expect(draw(players, [], seed)).toEqual(draw(players, [], seed));
        },
      ),
      { numRuns: 50 },
    );
  });
});
