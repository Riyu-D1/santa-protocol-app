import { afterEach, describe, expect, it, vi } from "vitest";

const globalDb = globalThis as { __santaFakeDatabaseClient?: unknown };

afterEach(() => {
  delete process.env.DATABASE_CLIENT;
  delete process.env.E2E_SEED_PUBLIC_GAME;
  delete globalDb.__santaFakeDatabaseClient;
});

describe("database client assembly", () => {
  it("shares the explicit fake database across fresh Next.js module graphs", async () => {
    process.env.DATABASE_CLIENT = "fake";
    const first = await import("./client");
    const firstDb = first.getDatabaseClient();
    await firstDb.insert("fake_shared_probe", { id: "probe-1", value: "written" });

    vi.resetModules();
    const second = await import("./client");
    const secondDb = second.getDatabaseClient();
    expect(await secondDb.selectById("fake_shared_probe", "probe-1")).toMatchObject({ value: "written" });
  });
});
