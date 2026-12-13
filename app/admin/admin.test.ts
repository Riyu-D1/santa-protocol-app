import { afterEach, describe, expect, it, vi } from "vitest";
import { games, players } from "@/lib/db";
import { FakeDatabaseClient } from "@/lib/db/fake";
import { ADMIN_COOKIE, sessionValue } from "./auth";
import { createDemoGame } from "./demo-game";
import { readFlash } from "./flash";
import { maskHandle } from "./mask";
import { POST as adminSession } from "./session/route";
import { loadAdminSnapshot, retryFailedJobs, setOutsideUser } from "./stats";

const demoEnv = { DEMO_MODE: "true", ADMIN_TOKEN: "test-admin-token" };

describe("admin privacy and counts", () => {
  it("masks phone numbers and never exposes the raw handle in snapshots", async () => {
    expect(maskHandle("+447700900123")).toBe("+44 •••• •• 123");
    const client = new FakeDatabaseClient();
    const game = await games.create({ code: "SRC1AB", name: "Source round" }, client);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+447700900123",
        display_name: "+447700900123",
        joined_via: "sms_link",
        is_outside_user: true
      },
      client
    );
    await games.create({ code: "REF1AB", name: "Referred round", referred_by_game_id: game.id }, client);

    const snapshot = await loadAdminSnapshot(client, new Date("2026-12-12T12:00:00.000Z"));
    expect(snapshot.outsideCount).toBe(1);
    expect(snapshot.referrals.referredGames).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain("+447700900123");
    expect(JSON.stringify(snapshot)).toContain("+44 •••• •• 123");

    expect(await setOutsideUser(player.id, false, client)).toBe("ok");
    expect((await loadAdminSnapshot(client)).outsideCount).toBe(0);
  });

  it("sanitises flash query data instead of reflecting arbitrary text", () => {
    const flash = readFlash({ notice: "started", code: "ABC<script>" });
    expect(flash?.body).toBe("Demo game is open.");
    expect(JSON.stringify(flash)).not.toContain("script");
  });
});

describe("demo controls", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("starts only labelled demo games when demo mode is on", async () => {
    const client = new FakeDatabaseClient();
    const game = await createDemoGame("  MOCK round  ", { client, envSource: demoEnv, codeFactory: () => "DEMOAB" });
    expect(game).toMatchObject({ is_demo: true, state: "OPEN", code: "DEMOAB", name: "MOCK round" });
    await expect(createDemoGame("Nope", { client, envSource: { DEMO_MODE: "false" } })).rejects.toThrow("demo-off");
  });
});

describe("operator job controls", () => {
  it("requeues failed and dead jobs without exposing their contents", async () => {
    const client = new FakeDatabaseClient();
    const now = new Date("2026-12-12T12:00:00.000Z").toISOString();
    await client.insert("outbox", {
      id: "00000000-0000-4000-8000-000000000101",
      game_id: null,
      chat_id: "+15550000001",
      payload_json: { target_type: "direct", text: "hidden" },
      not_before: now,
      status: "failed",
      attempts: 8,
      idempotency_key: "retry-test",
      next_attempt_at: now,
      claimed_at: now,
      provider: "fake",
      recipient_hash: "hash",
      created_at: now,
      updated_at: now
    });
    expect(await retryFailedJobs(client, new Date(now))).toBe(1);
    const row = await client.selectById("outbox", "00000000-0000-4000-8000-000000000101") as Record<string, unknown>;
    expect(row).toMatchObject({ status: "queued", attempts: 0, last_error: null });
  });
});

describe("admin session route", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sets a hashed session cookie and never echoes the token", async () => {
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    vi.stubEnv("DEMO_MODE", "true");
    const form = new FormData();
    form.set("intent", "unlock");
    form.set("token", "test-admin-token");
    const response = await adminSession(new Request("http://localhost/admin/session", { method: "POST", body: form }));
    expect(response.status).toBe(303);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${ADMIN_COOKIE}=`);
    expect(cookie).toContain(sessionValue("test-admin-token"));
    expect(cookie).not.toContain("test-admin-token");
  });

  it("ignores operator actions without a session", async () => {
    vi.stubEnv("ADMIN_TOKEN", "test-admin-token");
    const form = new FormData();
    form.set("intent", "retry-failed");
    const response = await adminSession(new Request("http://localhost/admin/session", { method: "POST", body: form }));
    expect(response.headers.get("location")).toContain("error=locked");
  });
});
