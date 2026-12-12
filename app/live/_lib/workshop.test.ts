import { describe, expect, it } from "vitest";
import { handoffBetween, mockWorkshopEvents, workshopEventsFromSse } from "./workshop";

describe("workshop SSE playback", () => {
  it("plays each beat from a fake stream once and drops leaks", () => {
    const all = mockWorkshopEvents();
    const poison = {
      id: "00000000-0000-4000-8000-0000000000ee",
      at: "2026-12-12T10:09:00.000Z",
      agent: "matchmaker",
      kind: "draw",
      summary: "Ada gives to Ben on +447700900111"
    };
    const stream = [
      `event: state\ndata: ${JSON.stringify({ workshop: all.slice(0, 4) })}\n\n`,
      `event: state\ndata: ${JSON.stringify({ workshop: [...all, poison] })}\n\n`,
      `event: state\ndata: ${JSON.stringify({ workshop: all })}\n\n`
    ].join("");

    const played = workshopEventsFromSse(stream);
    expect(played.map((event) => event.id)).toEqual(all.map((event) => event.id));
    expect(played.map((event) => event.kind)).toEqual([
      "join",
      "join",
      "join",
      "group_created",
      "player_added",
      "player_added",
      "player_added",
      "wishlist",
      "search",
      "draw",
      "budget",
      "payment"
    ]);
    const packed = JSON.stringify(played);
    expect(packed).not.toContain("gives to");
    expect(packed).not.toContain("+447700900111");
    expect(packed).toContain("Gift Scout found 3 candidates.");
    expect(packed).toContain("Names stay hidden");

    const search = played.find((event) => event.kind === "search");
    const draw = played.find((event) => event.kind === "draw");
    const beforeDraw = played[played.findIndex((event) => event.kind === "draw") - 1] ?? null;
    expect(handoffBetween(search ?? null, draw ?? null)).toEqual({ from: "giftscout", to: "matchmaker" });
    expect(handoffBetween(beforeDraw, draw ?? null)?.from).toBe("giftscout");
  });
});
