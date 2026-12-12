import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trackShipmasUser } from "./track";

describe("trackShipmasUser", () => {
  const originalKey = process.env.MS_INGEST_KEY;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.MS_INGEST_KEY;
    else process.env.MS_INGEST_KEY = originalKey;
    vi.unstubAllGlobals();
  });

  it("sends one ingest call per inbound message with the key header and hashed project identity", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    await trackShipmasUser("+15550000001");
    await trackShipmasUser("+15550000001");

    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = vi.mocked(fetch).mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://app.merryshipmas.com/api/v1/public/users");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "X-MS-Ingest-Key": "test-ingest-key" });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ project_id: "santa-protocol", channel: "linq" });
    expect(body.hashed_person_id).toMatch(/^u_[a-f0-9]{24}$/);
    expect(body.hashed_person_id).not.toContain("15550000001");
  });

  it("sends nothing when the key is empty", async () => {
    process.env.MS_INGEST_KEY = "";
    await trackShipmasUser("+15550000001");
    expect(fetch).not.toHaveBeenCalled();
  });
});
