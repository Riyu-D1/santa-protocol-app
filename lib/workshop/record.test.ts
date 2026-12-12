import { describe, expect, it } from "vitest";
import { MockMemoryDatabaseClient } from "../linq/testing/memory-db";
import { agentEvents } from "../db/agent-events";
import { recordWorkshopEvent } from "./record";

const gameId = "00000000-0000-4000-8000-000000000099";

describe("recordWorkshopEvent", () => {
  it("stores a draw once and never the pairs", async () => {
    const db = new MockMemoryDatabaseClient();
    await recordWorkshopEvent({ gameId, agent: "matchmaker", kind: "draw", count: 3, client: db });
    await recordWorkshopEvent({ gameId, agent: "matchmaker", kind: "draw", count: 3, client: db });
    const rows = await agentEvents.listByGame(gameId, db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.summary).toBe("Matchmaker shuffled 3 pairs. Names stay hidden.");
    expect(JSON.stringify(rows)).not.toMatch(/giver|receiver|\+\d{6,}/);
  });

  it("keeps a new wishlist count and drops nothing secret", async () => {
    const db = new MockMemoryDatabaseClient();
    await recordWorkshopEvent({ gameId, agent: "interviewer", kind: "wishlist", count: 1, client: db });
    await recordWorkshopEvent({ gameId, agent: "interviewer", kind: "wishlist", count: 1, client: db });
    await recordWorkshopEvent({ gameId, agent: "interviewer", kind: "wishlist", count: 2, client: db });
    const rows = await agentEvents.listByGame(gameId, db);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.summary).sort()).toEqual([
      "Interviewer collected 1 wishlist. Contents stay private.",
      "Interviewer collected 2 wishlists. Contents stay private."
    ]);
  });
});
