import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/dashboard/state", () => {
  it("requires a game code", async () => {
    const response = await GET(new Request("http://localhost/api/dashboard/state"));
    expect(response.status).toBe(400);
  });

  it("serves a labelled MOCK board with no raw phones or pairs", async () => {
    const response = await GET(new Request("http://localhost/api/dashboard/state?game=MOCK&moment=block"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.mock).toBe(true);
    expect(body.pairs).toBeNull();
    expect(body.blocks[0].ruleId).toBe("G1");
    expect(body.referrals.referredGames).toBe(0);
    expect(JSON.stringify(body)).not.toContain("+447700900111");
  });

  it("keeps pairs hidden even on the finished public fixture", async () => {
    const response = await GET(new Request("http://localhost/api/dashboard/state?game=MOCK&moment=reveal"));
    const body = await response.json();
    expect(body.mock).toBe(true);
    expect(body.revealed).toBe(false);
    expect(body.pairs).toBeNull();
    expect(JSON.stringify(body)).not.toContain("gives to");
  });

  it("does not invent a missing game when the database is down", async () => {
    const response = await GET(new Request("http://localhost/api/dashboard/state?game=NOPE"));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({ error: "database_unavailable" });
  });
});
