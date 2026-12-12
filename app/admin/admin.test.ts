import { afterEach, describe, expect, it, vi } from "vitest";
import { games, payments, players } from "@/lib/db";
import { POST as startDemo } from "@/app/api/demo/start/route";
import { ADMIN_COOKIE, sessionValue } from "./auth";
import { createDemoGame } from "@/app/api/demo/start/create-demo-game";
import { markDemoPaymentsPaid } from "./demo-payments";
import { readFlash } from "./flash";
import { maskHandle } from "./mask";
import { advanceDemoGame, leakDemoGame, partARouteMounted } from "./part-a";
import { POST as adminSession } from "./session/route";
import { loadAdminSnapshot, setOutsideUser } from "./stats";
import { MemoryDatabaseClient } from "./test-support/memory-client";

const demoEnv = { DEMO_MODE: "true", ADMIN_TOKEN: "test-admin-token" };

describe("admin masks and flashes", () => {
  it("masks phone numbers the way the dashboard spec shows", () => {
    expect(maskHandle("+447700900123")).toBe("+44 •••• •• 123");
    expect(maskHandle("+14155552671")).toBe("+1 •••• •• 671");
    expect(maskHandle("ada@example.com")).toBe("a•••@example.com");
    expect(maskHandle("+447700900123")).not.toContain("7700900");
  });

  it("keeps leak text and raw handles out of the flash", () => {
    const flash = readFlash({
      notice: "leak",
      via: "part-a",
      code: "ABCD",
      verdict: "block",
      rule: "G3",
      mock: "1"
    });
    expect(flash?.title).toBe("BLOCKED");
    expect(flash?.body).toContain("MOCK");
    expect(flash?.body).toContain("G3");
    expect(flash?.body).not.toMatch(/Santa is/i);
  });
});

describe("admin counts", () => {
  it("counts outside users and referrals from the database, including zero", async () => {
    const client = new MemoryDatabaseClient();
    const source = await games.create({ code: "SRC1", name: "Source round" }, client);
    await players.create(
      {
        game_id: source.id,
        handle: "+447700900123",
        display_name: "+447700900123",
        joined_via: "sms_link",
        is_outside_user: true
      },
      client
    );
    const tester = await players.create(
      {
        game_id: source.id,
        handle: "builder@example.com",
        display_name: "Builder",
        joined_via: "manual",
        is_outside_user: false
      },
      client
    );
    await games.create(
      { code: "REF1", name: "Referred round", referred_by_game_id: source.id },
      client
    );

    const snapshot = await loadAdminSnapshot(client, new Date("2026-12-12T12:00:00.000Z"));
    expect(snapshot.outsideCount).toBe(1);
    expect(snapshot.countedOn).toBe("12 Dec 2026");
    expect(snapshot.referrals.referredGames).toBe(1);
    expect(snapshot.referrals.distinctSources).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain("+447700900123");
    expect(JSON.stringify(snapshot)).toContain("+44 •••• •• 123");

    expect(await setOutsideUser(tester.id, true, client)).toBe("ok");
    expect((await loadAdminSnapshot(client)).outsideCount).toBe(2);

    const empty = new MemoryDatabaseClient();
    const none = await loadAdminSnapshot(empty);
    expect(none.outsideCount).toBe(0);
    expect(none.referrals.referredGames).toBe(0);
    expect(none.referrals.distinctSources).toBe(0);
  });
});

describe("demo controls", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("starts a demo game only when demo mode is on", async () => {
    const client = new MemoryDatabaseClient();
    const game = await createDemoGame("  MOCK round  ", { client, envSource: demoEnv, codeFactory: () => "DEMO" });
    expect(game.is_demo).toBe(true);
    expect(game.state).toBe("OPEN");
    expect(game.code).toBe("DEMO");
    expect(game.name).toBe("MOCK round");
    await expect(createDemoGame("Nope", { client, envSource: { DEMO_MODE: "false" } })).rejects.toThrow("demo-off");
  });

  it("advances a demo game with the labelled stub when Part A is not mounted", async () => {
    const client = new MemoryDatabaseClient();
    const game = await createDemoGame("Demo round", { client, envSource: demoEnv, codeFactory: () => "ADVN" });
    const fetchImpl = vi.fn();
    const result = await advanceDemoGame(game, {
      origin: "http://localhost",
      client,
      envSource: demoEnv,
      fetchImpl,
      mounted: false
    });
    expect(result).toMatchObject({ ok: true, via: "stub", state: "POLLING" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await games.getById(game.id, client))?.state).toBe("POLLING");
  });

  it("does not advance locally when Part A accepts the call", async () => {
    const client = new MemoryDatabaseClient();
    const game = await createDemoGame("Demo round", { client, envSource: demoEnv, codeFactory: () => "PART" });
    let seen: Request | undefined;
    const fetchImpl: typeof fetch = async (input, init) => {
      seen = input instanceof Request ? input : new Request(input, init);
      return Response.json({ state: "LOCKED" });
    };
    const result = await advanceDemoGame(game, {
      origin: "http://localhost",
      client,
      envSource: demoEnv,
      fetchImpl,
      mounted: true
    });
    expect(result).toMatchObject({ ok: true, via: "part-a", state: "LOCKED" });
    expect((await games.getById(game.id, client))?.state).toBe("OPEN");
    expect(seen?.headers.get("authorization")).toBe("Bearer test-admin-token");
    expect(seen?.url).toBe("http://localhost/api/demo/advance");
  });

  it("calls the mounted leak route and keeps the mock names out of the result", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    const client = new MemoryDatabaseClient();
    const game = await createDemoGame("Demo round", { client, envSource: demoEnv, codeFactory: () => "LEAK" });
    const result = await leakDemoGame(game, { origin: "http://localhost", envSource: demoEnv });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.via).toBe("part-a");
    expect(result.verdict).toBe("block");
    expect(result.ruleId).toMatch(/^G[1-7]$/);
    expect(result.mock).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/Santa is|Testington|1555000/i);
    expect(await client.count("guardian_events")).toBe(0);
  });

  it("uses the leak stub only when the route is absent", async () => {
    const client = new MemoryDatabaseClient();
    const game = await createDemoGame("Demo round", { client, envSource: demoEnv, codeFactory: () => "STUB" });
    const fetchImpl = vi.fn();
    const result = await leakDemoGame(game, {
      origin: "http://localhost",
      client,
      envSource: demoEnv,
      fetchImpl,
      mounted: false
    });
    expect(result).toMatchObject({ ok: true, via: "stub", verdict: null });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(partARouteMounted("advance", () => false)).toBe(false);
    expect(partARouteMounted("leak", () => true)).toBe(true);
  });

  it("marks only requested payments on demo games and labels the result MOCK", async () => {
    const client = new MemoryDatabaseClient();
    const demo = await createDemoGame("Demo round", { client, envSource: demoEnv, codeFactory: () => "PAY1" });
    const real = await games.create({ code: "REAL", name: "Real round", is_demo: false }, client);
    const player = await players.create(
      { game_id: demo.id, handle: "+15550000000", display_name: "Payer", joined_via: "manual" },
      client
    );
    const requested = await payments.create(
      { game_id: demo.id, player_id: player.id, purpose: "pot", amount_minor: 500, currency: "usd", status: "requested" },
      client
    );
    await payments.create(
      {
        game_id: demo.id,
        player_id: player.id,
        purpose: "gift",
        amount_minor: 100,
        currency: "usd",
        status: "canceled"
      },
      client
    );

    const paid = await markDemoPaymentsPaid(demo.id, { client, envSource: demoEnv });
    expect(paid).toMatchObject({ ok: true, label: "MOCK", marked: 1, code: "PAY1" });
    expect((await payments.getById(requested.id, client))?.status).toBe("succeeded");
    expect(await markDemoPaymentsPaid(real.id, { client, envSource: demoEnv })).toMatchObject({ ok: false, error: "not-demo" });
    expect(await markDemoPaymentsPaid(demo.id, { client, envSource: { DEMO_MODE: "false" } })).toMatchObject({
      ok: false,
      error: "demo-off"
    });
  });
});

describe("admin routes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects demo start without the admin token", async () => {
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    vi.stubEnv("DEMO_MODE", "true");
    const response = await startDemo(
      new Request("http://localhost/api/demo/start", {
        method: "POST",
        headers: { authorization: "Bearer wrong-token", "content-type": "application/json" },
        body: JSON.stringify({ name: "Demo round" })
      })
    );
    expect(response.status).toBe(401);
    const body = await response.text();
    expect(body).not.toContain("test-admin-token");
    expect(body).not.toContain("wrong-token");
  });

  it("refuses demo start when demo mode is off", async () => {
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    vi.stubEnv("DEMO_MODE", "false");
    const response = await startDemo(
      new Request("http://localhost/api/demo/start", {
        method: "POST",
        headers: { authorization: "Bearer test-admin-token", "content-type": "application/json" },
        body: JSON.stringify({})
      })
    );
    expect(response.status).toBe(403);
  });

  it("sets a hashed session cookie and never echoes the token", async () => {
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    vi.stubEnv("DEMO_MODE", "true");
    const form = new FormData();
    form.set("intent", "unlock");
    form.set("token", "test-admin-token");
    const response = await adminSession(new Request("http://localhost/admin/session", { method: "POST", body: form }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("notice=unlocked");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${ADMIN_COOKIE}=`);
    expect(cookie).toContain(sessionValue("test-admin-token"));
    expect(cookie).not.toContain("test-admin-token");
  });

  it("locks the session and ignores demo actions without it", async () => {
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    vi.stubEnv("DEMO_MODE", "true");
    const locked = new FormData();
    locked.set("intent", "advance");
    const denied = await adminSession(new Request("http://localhost/admin/session", { method: "POST", body: locked }));
    expect(denied.headers.get("location")).toContain("error=locked");

    const form = new FormData();
    form.set("intent", "lock");
    const response = await adminSession(
      new Request("http://localhost/admin/session", {
        method: "POST",
        headers: { cookie: `${ADMIN_COOKIE}=${sessionValue("test-admin-token")}` },
        body: form
      })
    );
    expect(response.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
  });
});
