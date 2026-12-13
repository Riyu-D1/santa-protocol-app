import { NoValidDrawError, type DrawExclusion, type DrawResult } from "../../types";

export { NoValidDrawError };
export type { DrawExclusion, DrawPair, DrawResult } from "../../types";

export type PlayerId = string;

export const NO_VALID_DRAW = "NO_VALID_DRAW" as const;

type Rng = () => number;

function fail(): never {
  throw new NoValidDrawError();
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) || 0x9e3779b9;
}

function mulberry32(initialState: number): Rng {
  let state = initialState >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function createRng(seed: string): Rng {
  return mulberry32(hashSeed(seed));
}

function generatedSeed(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.getRandomValues) {
    const values = new Uint32Array(2);
    cryptoApi.getRandomValues(values);
    return `auto-${[...values].map((value) => value.toString(36)).join("")}`;
  }
  return `auto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function shuffled<T>(values: readonly T[], rng: Rng): T[] {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function normaliseExclusion(pair: DrawExclusion): readonly [PlayerId, PlayerId] {
  return [pair.player_a, pair.player_b] as const;
}

function exclusionKey(first: PlayerId, second: PlayerId): string {
  const [low, high] = first < second ? [first, second] : [second, first];
  return JSON.stringify([low, high]);
}

function validatePlayers(players: readonly PlayerId[]): void {
  // A two-player "secret" Santa is meaningless (each person knows the other),
  // so the minimum real game size of three is enforced here as well as in the
  // conductor.
  if (!Array.isArray(players) || players.length < 3 || players.length > 31) {
    fail();
  }
  const seen = new Set<PlayerId>();
  for (const player of players) {
    if (typeof player !== "string" || player.trim().length === 0) {
      fail();
    }
    if (seen.has(player)) {
      fail();
    }
    seen.add(player);
  }
}

function buildExclusionSet(
  exclusions: readonly DrawExclusion[],
  playerSet: ReadonlySet<PlayerId>
): ReadonlySet<string> {
  const blocked = new Set<string>();
  for (const exclusion of exclusions) {
    const [first, second] = normaliseExclusion(exclusion);
    if (!playerSet.has(first) || !playerSet.has(second)) {
      fail();
    }
    if (first === second) {
      fail();
    }
    blocked.add(exclusionKey(first, second));
  }
  return blocked;
}

function isBlocked(
  blocked: ReadonlySet<string>,
  giver: PlayerId,
  receiver: PlayerId
): boolean {
  return giver === receiver || blocked.has(exclusionKey(giver, receiver));
}

function permutationIsValid(
  players: readonly PlayerId[],
  receivers: readonly PlayerId[],
  blocked: ReadonlySet<string>
): boolean {
  return players.every((giver, index) => !isBlocked(blocked, giver, receivers[index]));
}

function isSingleCycle(players: readonly PlayerId[], receivers: readonly PlayerId[]): boolean {
  const receiverFor = new Map(players.map((giver, index) => [giver, receivers[index]]));
  let current = players[0];
  for (let steps = 0; steps < players.length; steps += 1) {
    const next = receiverFor.get(current);
    if (next === undefined) return false;
    current = next;
    if (current === players[0]) return steps === players.length - 1;
  }
  return false;
}

function hasPerfectMatching(
  givers: readonly PlayerId[],
  receivers: ReadonlySet<PlayerId>,
  isAllowed: (giver: PlayerId, receiver: PlayerId) => boolean
): boolean {
  if (givers.length !== receivers.size) {
    return false;
  }

  const receiverToGiver = new Map<PlayerId, PlayerId>();

  function augment(giver: PlayerId, seenReceivers: Set<PlayerId>): boolean {
    for (const receiver of receivers) {
      if (seenReceivers.has(receiver) || !isAllowed(giver, receiver)) {
        continue;
      }
      seenReceivers.add(receiver);
      const currentGiver = receiverToGiver.get(receiver);
      if (currentGiver === undefined || augment(currentGiver, seenReceivers)) {
        receiverToGiver.set(receiver, giver);
        return true;
      }
    }
    return false;
  }

  let matched = 0;
  for (const giver of givers) {
    if (augment(giver, new Set<PlayerId>())) {
      matched += 1;
    }
  }
  return matched === givers.length;
}

function matchingGuidedDraw(
  players: readonly PlayerId[],
  blocked: ReadonlySet<string>,
  rng: Rng
): Map<PlayerId, PlayerId> {
  const isAllowed = (giver: PlayerId, receiver: PlayerId) => !isBlocked(blocked, giver, receiver);
  const allReceivers = new Set(players);

  if (!hasPerfectMatching(players, allReceivers, isAllowed)) {
    fail();
  }

  const assigned = new Map<PlayerId, PlayerId>();
  const remainingReceivers = new Set(players);
  let remainingGivers = shuffled(players, rng);

  while (remainingGivers.length > 0) {
    const availableByGiver = new Map(
      remainingGivers.map((giver) => [
        giver,
        [...remainingReceivers].filter((receiver) => isAllowed(giver, receiver))
      ])
    );
    const fewestChoices = Math.min(
      ...[...availableByGiver.values()].map((receivers) => receivers.length)
    );
    const candidateGivers = remainingGivers.filter(
      (giver) => (availableByGiver.get(giver) ?? []).length === fewestChoices
    );
    const giver = candidateGivers[Math.floor(rng() * candidateGivers.length)];
    const candidates = shuffled(availableByGiver.get(giver) ?? [], rng);

    let chosenReceiver: PlayerId | undefined;
    for (const receiver of candidates) {
      assigned.set(giver, receiver);
      remainingReceivers.delete(receiver);
      const nextGivers = remainingGivers.filter((candidate) => candidate !== giver);
      const stillPossible =
        nextGivers.length === 0 || hasPerfectMatching(nextGivers, remainingReceivers, isAllowed);
      if (stillPossible) {
        chosenReceiver = receiver;
        remainingGivers = nextGivers;
        break;
      }
      assigned.delete(giver);
      remainingReceivers.add(receiver);
    }

    if (chosenReceiver === undefined) {
      fail();
    }
  }

  return assigned;
}

/**
 * Draw a complete Secret Santa permutation.
 *
 * The function is deterministic for a supplied seed. It first tries seeded
 * random derangements, then falls back to a matching-guided search. The
 * fallback is guaranteed to find a draw whenever a perfect matching exists
 * for the 3-31 player sizes supported by the game.
 */
export function draw(
  players: readonly PlayerId[],
  exclusions: readonly DrawExclusion[] = [],
  seed?: string
): DrawResult {
  validatePlayers(players);
  const playerSet = new Set(players);
  const blocked = buildExclusionSet(exclusions, playerSet);
  const resolvedSeed = seed ?? generatedSeed();
  if (typeof resolvedSeed !== "string" || resolvedSeed.length === 0) {
    fail();
  }
  const rng = createRng(resolvedSeed);

  const retryCount = Math.min(2048, Math.max(128, players.length * players.length * 8));
  for (let attempt = 0; attempt < retryCount; attempt += 1) {
    const receivers = shuffled(players, rng);
    if (
      permutationIsValid(players, receivers, blocked) &&
      (isSingleCycle(players, receivers) || attempt >= retryCount / 2)
    ) {
      return {
        pairs: players.map((giver, index) => ({ giver, receiver: receivers[index] })),
        seed: resolvedSeed
      };
    }
  }

  const assignment = matchingGuidedDraw(players, blocked, rng);
  return {
    pairs: players.map((giver) => {
      const receiver = assignment.get(giver);
      if (receiver === undefined) {
        fail();
      }
      return { giver, receiver };
    }),
    seed: resolvedSeed
  };
}
