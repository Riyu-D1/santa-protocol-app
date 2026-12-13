/**
 * B1 regression — "games stall after 3 players join".
 *
 * On origin/main the group/poll machinery was created at the third join and
 * later joiners were never added, so the game could never finish. In the
 * public spec there is no poll gate at all: players join while the game is
 * OPEN, whenever they like, and the host-triggered draw covers every active
 * player exactly once.
 *
 * These tests are written against EnginePort and currently exercise the
 * reference engine; rebinding to lib/engine is the WS-C integration step
 * (docs/QUALITY.md). Against origin/main logic every test fails: later
 * joiners receive no assignment DM and the game never reaches a drawn state.
 */
import { describe, expect, it } from "vitest";
import { createWorld, textIn } from "../harness/binding";
import {
  HOST,
  P2,
  P3,
  P4,
  P5,
  P6,
  createGame,
  joinAndName,
  nameHost
} from "../harness/scenario";

function assignmentDms(world: ReturnType<typeof createWorld>, handle: string) {
  return world.provider.sent.filter(
    (m) => m.to === handle && m.text.startsWith("You're buying for")
  );
}

async function drawGame(world: ReturnType<typeof createWorld>) {
  await textIn(world, HOST, "DRAW");
}

describe("B1: joiners after the third player are full participants", () => {
  it("5 players joining in order all receive exactly one assignment DM", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await joinAndName(world, code, P3, "Chris");
    await joinAndName(world, code, P4, "Dana");
    await joinAndName(world, code, P5, "Eli");

    await drawGame(world);

    const game = world.engine.gameByCode(code);
    expect(game?.state).toBe("DRAWN");
    expect(game?.assignments).toHaveLength(5);
    for (const handle of [HOST, P2, P3, P4, P5]) {
      expect(assignmentDms(world, handle)).toHaveLength(1);
    }
  });

  it("join order of the 3rd/4th/5th player does not matter", async () => {
    const orders: Array<[string, string][]> = [
      [
        [P3, "Chris"],
        [P4, "Dana"],
        [P5, "Eli"]
      ],
      [
        [P5, "Eli"],
        [P3, "Chris"],
        [P4, "Dana"]
      ],
      [
        [P4, "Dana"],
        [P5, "Eli"],
        [P3, "Chris"]
      ]
    ];
    for (const order of orders) {
      const world = createWorld();
      const code = await createGame(world);
      await nameHost(world);
      await joinAndName(world, code, P2, "Belle");
      for (const [handle, name] of order) {
        await joinAndName(world, code, handle, name);
      }
      await drawGame(world);
      const game = world.engine.gameByCode(code);
      expect(game?.state).toBe("DRAWN");
      expect(game?.assignments).toHaveLength(5);
    }
  });

  it("a player joining while the game is still OPEN just before the draw is included", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await joinAndName(world, code, P3, "Chris");
    // Fourth player sneaks in moments before the host draws.
    await joinAndName(world, code, P4, "Dana");
    await textIn(world, HOST, "go ahead");

    const game = world.engine.gameByCode(code);
    expect(game?.state).toBe("DRAWN");
    expect(game?.assignments).toHaveLength(4);
    expect(assignmentDms(world, P4)).toHaveLength(1);
  });

  it("a joiner after DRAWN is refused and the draw is unchanged", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await joinAndName(world, code, P3, "Chris");
    await drawGame(world);

    const before = world.engine.gameByCode(code)?.assignments.length;
    await textIn(world, P6, `JOIN ${code}`);

    const game = world.engine.gameByCode(code);
    expect(game?.players.find((p) => p.handle === P6)).toBeUndefined();
    expect(game?.assignments).toHaveLength(before ?? 0);
    const refusal = world.provider.sent.filter(
      (m) => m.to === P6 && m.text.includes("already drawn")
    );
    expect(refusal.length).toBeGreaterThan(0);
  });

  it("joining a FINISHED game is refused with no side effects", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await joinAndName(world, code, P3, "Chris");
    await drawGame(world);
    await textIn(world, HOST, "CLOSE");
    expect(world.engine.gameByCode(code)?.state).toBe("FINISHED");

    const sentBefore = world.provider.sent.length;
    await textIn(world, P6, `JOIN ${code}`);
    expect(world.engine.gameByCode(code)?.players.find((p) => p.handle === P6)).toBeUndefined();
    const replies = world.provider.sent.slice(sentBefore).filter((m) => m.to === P6);
    expect(replies.length).toBeGreaterThan(0);
    expect(replies[0].text).toMatch(/couldn't find|already drawn|closed|finished/i);
  });

  it("draw with fewer than 3 players does not transition and explains why", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await drawGame(world);
    expect(world.engine.gameByCode(code)?.state).toBe("OPEN");
    const explanation = world.provider.sent.filter(
      (m) => m.to === HOST && /at least (3|three)/.test(m.text)
    );
    expect(explanation).toHaveLength(1);
  });
});
