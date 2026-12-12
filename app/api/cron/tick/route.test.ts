import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  closeDuePolls: vi.fn(async () => 0),
  recoverOpenGames: vi.fn(async () => 0),
  flushOutbox: vi.fn(async () => ({ attempted: 0, sent: 0, failed: 0 }))
}));

vi.mock("@/lib/agents/conductor", () => ({
  closeDuePolls: mocks.closeDuePolls,
  recoverOpenGames: mocks.recoverOpenGames
}));

vi.mock("@/lib/linq/outbound", () => ({
  flushOutbox: mocks.flushOutbox
}));

vi.mock("@/lib/jobs", () => ({
  runDueJobs: vi.fn(async () => ({ ran: 0, failed: 0, dead: 0 }))
}));

vi.mock("@/lib/jobs/handlers", () => ({}));

vi.mock("@/lib/linq/reaper", () => ({
  reprocessStaleWebhookEvents: vi.fn(async () => ({ reprocessed: 0, failed: 0 }))
}));

import { GET } from "./route";

const TEST_SECRET = "cron-test-token";
const originalCronSecret = process.env.CRON_SECRET;

beforeEach(() => {
  mocks.closeDuePolls.mockClear();
  mocks.recoverOpenGames.mockClear();
  mocks.flushOutbox.mockClear();
});

afterEach(() => {
  if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = originalCronSecret;
});

function request(token?: string): Request {
  return new Request("http://localhost/api/cron/tick", {
    method: "GET",
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });
}

describe("GET /api/cron/tick auth", () => {
  it("rejects with 401 when the Authorization header is missing", async () => {
    process.env.CRON_SECRET = TEST_SECRET;
    const response = await GET(request());
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ ok: false });
    expect(mocks.closeDuePolls).not.toHaveBeenCalled();
    expect(mocks.recoverOpenGames).not.toHaveBeenCalled();
    expect(mocks.flushOutbox).not.toHaveBeenCalled();
  });

  it("rejects with 401 when the bearer token is wrong", async () => {
    process.env.CRON_SECRET = TEST_SECRET;
    const response = await GET(request("wrong-token"));
    expect(response.status).toBe(401);
    expect(mocks.closeDuePolls).not.toHaveBeenCalled();
    expect(mocks.recoverOpenGames).not.toHaveBeenCalled();
    expect(mocks.flushOutbox).not.toHaveBeenCalled();
  });

  it("rejects with 401 when the scheme is not Bearer", async () => {
    process.env.CRON_SECRET = TEST_SECRET;
    const response = await GET(
      new Request("http://localhost/api/cron/tick", {
        headers: { authorization: TEST_SECRET }
      })
    );
    expect(response.status).toBe(401);
    expect(mocks.closeDuePolls).not.toHaveBeenCalled();
    expect(mocks.recoverOpenGames).not.toHaveBeenCalled();
  });

  it("fails closed with 500 when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    const response = await GET(request(TEST_SECRET));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ ok: false, error: "cron_not_configured" });
    expect(mocks.closeDuePolls).not.toHaveBeenCalled();
    expect(mocks.recoverOpenGames).not.toHaveBeenCalled();
    expect(mocks.flushOutbox).not.toHaveBeenCalled();
  });

  it("accepts the correct bearer token and runs the tick work", async () => {
    process.env.CRON_SECRET = TEST_SECRET;
    const response = await GET(request(TEST_SECRET));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, recoveredOpenGames: 0 });
    expect(mocks.closeDuePolls).toHaveBeenCalledTimes(1);
    expect(mocks.recoverOpenGames).toHaveBeenCalledTimes(1);
    expect(mocks.flushOutbox).toHaveBeenCalledTimes(1);
  });
});
