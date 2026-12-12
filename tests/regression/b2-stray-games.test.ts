/**
 * B2 regression — "a plain JOIN without a code starts a stray new game".
 *
 * On origin/main, a bare JOIN (or ANY unrecognised text) from a sender not
 * found in an active game created a new game — including opted-out players,
 * finished players, and Android users whose sms: link dropped the body.
 *
 * Spec rules under test:
 * - bare JOIN creates a game only for a sender not already hosting one;
 * - bare JOIN from an existing host replies with the existing code;
 * - unrecognised text ("hi", empty Android body) never creates a game;
 * - LEFT/finished players texting anything do not spawn games;
 * - JOIN with an unknown or finished code has no side effects.
 */
import { describe, expect, it } from "vitest";
import { createWorld, textIn } from "../harness/binding";
import { HOST, P2, P3, P6, STRANGER, createGame, joinAndName, nameHost } from "../harness/scenario";

function gameCount(world: ReturnType<typeof createWorld>): number {
  return world.engine.allGames().length;
}

describe("B2: stray game creation is impossible", () => {
  it("first bare JOIN from a new number creates exactly one game", async () => {
    const world = createWorld();
    await textIn(world, HOST, "JOIN");
    expect(gameCount(world)).toBe(1);
    expect(world.engine.gamesHostedBy(HOST)).toHaveLength(1);
  });

  it("bare JOIN from an existing host creates no game and replies with the code", async () => {
    const world = createWorld();
    const code = await createGame(world);
    const before = world.provider.sent.length;
    await textIn(world, HOST, "JOIN");
    expect(gameCount(world)).toBe(1);
    const replies = world.provider.sent.slice(before).filter((m) => m.to === HOST);
    expect(replies.some((m) => m.text.includes(code))).toBe(true);
  });

  it("unrecognised text from an unknown number replies help and creates nothing", async () => {
    const world = createWorld();
    await textIn(world, STRANGER, "hi");
    expect(gameCount(world)).toBe(0);
    const replies = world.provider.sent.filter((m) => m.to === STRANGER);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain("Text JOIN to start");
  });

  it("Android-style empty body creates no game", async () => {
    const world = createWorld();
    await textIn(world, STRANGER, "");
    await textIn(world, STRANGER, "   ");
    await textIn(world, STRANGER, "?");
    expect(gameCount(world)).toBe(0);
  });

  it("random chatter never creates games, even over many messages", async () => {
    const world = createWorld();
    for (const text of ["hello?", "is this santa", "lol", "🎅", "ok", "yes", "no"]) {
      await textIn(world, STRANGER, text);
    }
    expect(gameCount(world)).toBe(0);
  });

  it("help replies to strangers are rate-limited to one per hour", async () => {
    const world = createWorld();
    await textIn(world, STRANGER, "hi");
    await textIn(world, STRANGER, "hello again");
    await textIn(world, STRANGER, "you there");
    const replies = world.provider.sent.filter((m) => m.to === STRANGER);
    expect(replies).toHaveLength(1);
  });

  it("a LEFT player texting random words spawns no game", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await textIn(world, P2, "LEAVE");
    expect(world.engine.gamesForHandle(P2)).toHaveLength(0);

    await textIn(world, P2, "hi");
    await textIn(world, P2, "what's the code again");
    expect(gameCount(world)).toBe(1); // only the original game exists
  });

  it("STOPped number is globally opted out and nothing creates a game for them", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await textIn(world, P2, "STOP");
    expect(world.engine.isOptedOut(P2)).toBe(true);

    const countBefore = gameCount(world);
    await textIn(world, P2, "hi");
    await textIn(world, P2, "JOIN");
    expect(gameCount(world)).toBe(countBefore);
    // No further messages go to an opted-out number.
    const afterStop = world.provider.sent.filter((m) => m.to === P2);
    expect(afterStop[afterStop.length - 1].text).toContain("opted out");
  });

  it("JOIN with an unknown code has no side effects", async () => {
    const world = createWorld();
    await textIn(world, P6, "JOIN ZZZZZ9");
    expect(gameCount(world)).toBe(0);
    const replies = world.provider.sent.filter((m) => m.to === P6);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain("couldn't find");
  });

  it("JOIN with a finished game's code never resurrects it", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await joinAndName(world, code, P3, "Chris");
    await textIn(world, HOST, "DRAW");
    await textIn(world, HOST, "CLOSE");
    const countBefore = gameCount(world);
    await textIn(world, P6, `JOIN ${code}`);
    expect(gameCount(world)).toBe(countBefore);
    expect(world.engine.gameByCode(code)?.players.find((p) => p.handle === P6)).toBeUndefined();
  });

  it("rejoining a game you LEFT works while it is OPEN", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    await textIn(world, P2, "LEAVE");
    await textIn(world, P2, `JOIN ${code}`);
    const player = world.engine.gameByCode(code)?.players.find((p) => p.handle === P2);
    expect(player?.state).toBe("active");
  });
});
