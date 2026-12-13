/**
 * Concurrency: at-least-once webhook delivery.
 *
 * Providers may deliver the same event more than once, and several deliveries
 * can be in flight simultaneously. Processing must happen exactly once per
 * event id.
 */
import { describe, expect, it } from "vitest";
import { createWorld } from "../harness/binding";
import { HOST } from "../harness/scenario";

describe("duplicate webhook delivery", () => {
  it("the same event delivered 3 times in parallel is processed exactly once", async () => {
    const world = createWorld({ providerLatencyMs: 2 });
    const event = {
      eventId: "evt-dup-1",
      messageId: "msg-dup-1",
      from: HOST,
      text: "JOIN",
      kind: "dm" as const
    };
    await Promise.all([
      world.intake.accept(event),
      world.intake.accept({ ...event }),
      world.intake.accept({ ...event })
    ]);

    expect(world.engine.allGames()).toHaveLength(1);
    const welcomes = world.provider.sent.filter(
      (m) => m.to === HOST && m.text.includes("What should we call you?")
    );
    expect(welcomes).toHaveLength(1);
  });

  it("the same event delivered sequentially twice is processed once", async () => {
    const world = createWorld();
    const event = {
      eventId: "evt-dup-2",
      messageId: "msg-dup-2",
      from: HOST,
      text: "JOIN",
      kind: "dm" as const
    };
    await world.intake.accept(event);
    const countAfterFirst = world.provider.sent.length;
    await world.intake.accept({ ...event });
    expect(world.provider.sent.length).toBe(countAfterFirst);
    expect(world.engine.allGames()).toHaveLength(1);
  });

  it("duplicate deliveries of a draw command never double-draw", async () => {
    const world = createWorld({ providerLatencyMs: 2 });
    const mk = (id: string, from: string, text: string) => ({
      eventId: id,
      messageId: `m-${id}`,
      from,
      text,
      kind: "dm" as const
    });
    // Build a 3-player game through distinct events.
    await world.intake.accept(mk("e1", HOST, "JOIN"));
    const code = world.engine.allGames()[0].code;
    await world.intake.accept(mk("e2", HOST, "Holly"));
    await world.intake.accept(mk("e3", "+15550000002", `JOIN ${code}`));
    await world.intake.accept(mk("e4", "+15550000002", "Belle"));
    await world.intake.accept(mk("e5", "+15550000003", `JOIN ${code}`));
    await world.intake.accept(mk("e6", "+15550000003", "Chris"));

    // The host's draw event arrives three times at once.
    const drawEvent = mk("e7-draw", HOST, "DRAW");
    await Promise.all([
      world.intake.accept(drawEvent),
      world.intake.accept({ ...drawEvent }),
      world.intake.accept({ ...drawEvent })
    ]);

    const game = world.engine.gameByCode(code);
    expect(game?.state).toBe("DRAWN");
    expect(game?.assignments).toHaveLength(3);
    for (const handle of [HOST, "+15550000002", "+15550000003"]) {
      const dms = world.provider.sent.filter(
        (m) => m.to === handle && m.text.startsWith("You're buying for")
      );
      expect(dms).toHaveLength(1);
    }
  });
});
