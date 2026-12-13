/**
 * Concurrency: many distinct events for one game arriving in parallel.
 *
 * Even when ten webhooks for the same game are in flight simultaneously, the
 * resulting state must be exactly as if they were processed in some serial
 * order — every effect applied once, transitions single-winner.
 */
import { describe, expect, it } from "vitest";
import { createWorld } from "../harness/binding";
import { HOST, P2, P3 } from "../harness/scenario";

function mk(id: string, from: string, text: string) {
  return { eventId: id, messageId: `m-${id}`, from, text, kind: "dm" as const };
}

describe("parallel webhooks for one game", () => {
  it("10 different events processed in parallel produce one consistent state", async () => {
    const world = createWorld({ providerLatencyMs: 2 });
    // Players join in parallel — 9 guests race into one game.
    await world.intake.accept(mk("setup-1", HOST, "JOIN"));
    const code = world.engine.allGames()[0].code;
    await world.intake.accept(mk("setup-2", HOST, "Holly"));

    const joiners = Array.from({ length: 9 }, (_, i) => `+1555000011${i}`);
    await Promise.all(
      joiners.flatMap((handle, i) => [
        world.intake.accept(mk(`join-${i}`, handle, `JOIN ${code}`))
      ])
    );
    // Names arrive in parallel too.
    await Promise.all(
      joiners.map((handle, i) => world.intake.accept(mk(`name-${i}`, handle, `Player${i}`)))
    );

    const game = world.engine.gameByCode(code);
    expect(game?.players.filter((p) => p.state === "active")).toHaveLength(10);
    expect(game?.players.every((p) => p.name !== null)).toBe(true);

    // Each joiner got exactly one welcome, not zero, not two.
    for (const handle of joiners) {
      const welcomes = world.provider.sent.filter(
        (m) => m.to === handle && m.text.includes("What should we call you?")
      );
      expect(welcomes).toHaveLength(1);
    }
  });

  it("two different draw events racing produce exactly one draw", async () => {
    const world = createWorld({ providerLatencyMs: 2 });
    await world.intake.accept(mk("s1", HOST, "JOIN"));
    const code = world.engine.allGames()[0].code;
    await world.intake.accept(mk("s2", HOST, "Holly"));
    await world.intake.accept(mk("s3", P2, `JOIN ${code}`));
    await world.intake.accept(mk("s4", P2, "Belle"));
    await world.intake.accept(mk("s5", P3, `JOIN ${code}`));
    await world.intake.accept(mk("s6", P3, "Chris"));

    await Promise.all([
      world.intake.accept(mk("draw-a", HOST, "DRAW")),
      world.intake.accept(mk("draw-b", HOST, "go ahead"))
    ]);

    const game = world.engine.gameByCode(code);
    expect(game?.state).toBe("DRAWN");
    expect(game?.assignments).toHaveLength(3);
    for (const handle of [HOST, P2, P3]) {
      const dms = world.provider.sent.filter(
        (m) => m.to === handle && m.text.startsWith("You're buying for")
      );
      expect(dms).toHaveLength(1);
    }
  });

  it("parallel joins and a parallel draw never include a half-joined player", async () => {
    const world = createWorld({ providerLatencyMs: 3 });
    await world.intake.accept(mk("t1", HOST, "JOIN"));
    const code = world.engine.allGames()[0].code;
    await world.intake.accept(mk("t2", HOST, "Holly"));
    await world.intake.accept(mk("t3", P2, `JOIN ${code}`));
    await world.intake.accept(mk("t4", P2, "Belle"));
    await world.intake.accept(mk("t5", P3, `JOIN ${code}`));
    await world.intake.accept(mk("t6", P3, "Chris"));

    // A fourth player has joined but not yet named themselves. Their name
    // message now races the host's draw. Serialisation means exactly one of
    // two consistent outcomes: the name lands first (draw includes all 4) or
    // the draw lands first (draw is blocked because a player is unnamed) —
    // never a torn state.
    const late = "+15550000077";
    await world.intake.accept(mk("t7", late, `JOIN ${code}`));
    await Promise.all([
      world.intake.accept(mk("t8", late, "Latecomer")),
      world.intake.accept(mk("t9", HOST, "DRAW"))
    ]);

    const game = world.engine.gameByCode(code);
    if (game?.state === "DRAWN") {
      expect(game.assignments).toHaveLength(4);
      const dms = world.provider.sent.filter(
        (m) => m.to === late && m.text.startsWith("You're buying for")
      );
      expect(dms).toHaveLength(1);
    } else {
      expect(game?.state).toBe("OPEN");
      // The draw was refused with an explanation, and crucially nobody
      // received a partial set of assignment DMs.
      const allAssignmentDms = world.provider.sent.filter((m) =>
        m.text.startsWith("You're buying for")
      );
      expect(allAssignmentDms).toHaveLength(0);
    }
  });
});
