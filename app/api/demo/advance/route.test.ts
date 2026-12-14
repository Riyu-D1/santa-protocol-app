import { afterEach, describe, expect, it, vi } from "vitest";
import { games, players } from "@/lib/db";
import { getDatabaseClient } from "@/lib/db/client";
import { POST } from "./route";

function stubDemoEnv() {
  vi.stubEnv("DATABASE_CLIENT", "fake");
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
}

function advanceRequest(body: object): Request {
  return new Request("http://localhost/api/demo/advance", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test-admin-token" },
    body: JSON.stringify(body)
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/demo/advance", () => {
  it("steps an empty demo game through every state without stalling at reveal", async () => {
    stubDemoEnv();
    const db = getDatabaseClient();
    const game = await games.create({ code: "ADV1", name: "MOCK advance", state: "OPEN", is_demo: true }, db);

    const seen: string[] = [];
    for (let step = 0; step < 8 && seen.at(-1) !== "REVEALED"; step += 1) {
      const response = await POST(advanceRequest({ gameId: game.id }));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.ok).toBe(true);
      seen.push(body.state);
    }

    expect(seen.at(-1)).toBe("REVEALED");
    expect((await games.getById(game.id, db))?.state).toBe("REVEALED");
    // No players were invented: the empty game is stepped as an honest, labelled shell.
    expect(await players.listByGame(game.id, db)).toHaveLength(0);
  });

  it("refuses when DEMO_MODE is off", async () => {
    vi.stubEnv("DATABASE_CLIENT", "fake");
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    const response = await POST(advanceRequest({ gameId: crypto.randomUUID() }));
    expect(response.status).toBe(403);
  });

  it("refuses without the admin token", async () => {
    stubDemoEnv();
    const response = await POST(
      new Request("http://localhost/api/demo/advance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gameId: crypto.randomUUID() })
      })
    );
    expect(response.status).toBe(401);
  });
});
