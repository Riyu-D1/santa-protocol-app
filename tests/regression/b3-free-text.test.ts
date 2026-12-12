/**
 * B3 regression — "free text like 'go ahead' is ignored".
 *
 * On origin/main every DM went to the Interviewer's regex wish extractor, so
 * "go ahead" was stored as a wish and nothing happened. In the spec, draw
 * aliases from the host trigger the draw; from a guest they are refused;
 * unrelated free text never triggers it.
 */
import { describe, expect, it } from "vitest";
import { createWorld, textIn } from "../harness/binding";
import { HOST, P2, P3, createGame, joinAndName, nameHost } from "../harness/scenario";

async function readyGame(world: ReturnType<typeof createWorld>) {
  const code = await createGame(world);
  await nameHost(world);
  await joinAndName(world, code, P2, "Belle");
  await joinAndName(world, code, P3, "Chris");
  return code;
}

describe("B3: free-text draw intents", () => {
  const triggers = ["go ahead", "lets go!!", "Go Ahead 🎅", "we're ready", "start the draw", "DRAW", "go"];

  for (const phrase of triggers) {
    it(`host saying "${phrase}" with 3 named players triggers the draw`, async () => {
      const world = createWorld();
      const code = await readyGame(world);
      await textIn(world, HOST, phrase);
      expect(world.engine.gameByCode(code)?.state).toBe("DRAWN");
      expect(world.engine.gameByCode(code)?.assignments).toHaveLength(3);
    });
  }

  it("guest saying 'go ahead' is politely refused and nothing is drawn", async () => {
    const world = createWorld();
    const code = await readyGame(world);
    await textIn(world, P2, "go ahead");
    expect(world.engine.gameByCode(code)?.state).toBe("OPEN");
    const replies = world.provider.sent.filter((m) => m.to === P2);
    expect(replies[replies.length - 1].text).toMatch(/only the host/i);
  });

  it.each(["nope not yet", "hold on", "wait for sarah", "drawbridge is a nice word"])(
    "host saying %s does NOT trigger the draw",
    async (phrase) => {
      const world = createWorld();
      const code = await readyGame(world);
      await textIn(world, HOST, phrase);
      expect(world.engine.gameByCode(code)?.state).toBe("OPEN");
    }
  );

  it("'go ahead' is never stored as a wishlist item", async () => {
    const world = createWorld();
    await readyGame(world);
    // Guest clears their pending wish prompt first with a real wish, then
    // says something that is not a wish command.
    await textIn(world, P2, "WISH a woolly scarf");
    await textIn(world, P2, "go ahead");
    // The draw was refused (guest), but critically no wish entry contains
    // the phrase — on origin/main "go ahead" became a stored "like".
    await textIn(world, P2, "WISHES");
    const wishesReply = world.provider.sent.filter((m) => m.to === P2 && m.text.includes("scarf"));
    expect(wishesReply).toHaveLength(1);
    expect(wishesReply[0].text.toLowerCase()).not.toContain("go ahead");
  });

  it("draw with unnamed players does not proceed and tells the host what is missing", async () => {
    const world = createWorld();
    const code = await createGame(world);
    await nameHost(world);
    await joinAndName(world, code, P2, "Belle");
    // Third player joins but never gives a name.
    await textIn(world, P3, `JOIN ${code}`);
    await textIn(world, HOST, "go ahead");
    expect(world.engine.gameByCode(code)?.state).toBe("OPEN");
    const replies = world.provider.sent.filter((m) => m.to === HOST);
    expect(replies[replies.length - 1].text).toMatch(/name/i);
  });
});
