import { expect } from "vitest";
import { createWorld, textIn, type HarnessWorld } from "./binding";

/** Test phone numbers — +1555 numbers are reserved for fiction. */
export const HOST = "+15550000001";
export const P2 = "+15550000002";
export const P3 = "+15550000003";
export const P4 = "+15550000004";
export const P5 = "+15550000005";
export const P6 = "+15550000006";
export const STRANGER = "+15550000099";

export interface JoinedGame {
  world: HarnessWorld;
  code: string;
}

/** Host creates a game; returns its code. */
export async function createGame(world: HarnessWorld, host = HOST): Promise<string> {
  const before = world.provider.sent.length;
  await textIn(world, host, "JOIN");
  expect(world.provider.sent.length).toBeGreaterThan(before);
  const games = world.engine.gamesHostedBy(host);
  expect(games).toHaveLength(1);
  return games[0].code;
}

/** A guest joins and gives their name (the two-step spec onboarding). */
export async function joinAndName(
  world: HarnessWorld,
  code: string,
  handle: string,
  name: string
): Promise<void> {
  await textIn(world, handle, `JOIN ${code}`);
  await textIn(world, handle, name);
}

/** Host gives their name right after creating the game. */
export async function nameHost(world: HarnessWorld, host = HOST, name = "Holly"): Promise<void> {
  await textIn(world, host, name);
}

/** Build a world with a host plus guests joined and named, in join order. */
export async function gameWithPlayers(
  handles: string[],
  names: string[]
): Promise<{ world: HarnessWorld; code: string }> {
  const world = createWorld();
  const code = await createGame(world, handles[0]);
  await nameHost(world, handles[0], names[0]);
  for (let i = 1; i < handles.length; i++) {
    await joinAndName(world, code, handles[i], names[i]);
  }
  return { world, code };
}
