import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trackShipmasUser } from "./track";

describe("trackShipmasUser", () => {
  const originalKey = process.env.MS_INGEST_KEY;
  const originalProjectId = process.env.MS_PROJECT_ID;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    delete process.env.MS_INGEST_KEY;
    delete process.env.MS_PROJECT_ID;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.MS_INGEST_KEY;
    else process.env.MS_INGEST_KEY = originalKey;
    if (originalProjectId === undefined) delete process.env.MS_PROJECT_ID;
    else process.env.MS_PROJECT_ID = originalProjectId;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function lastCall(): [string, RequestInit] {
    return vi.mocked(fetch).mock.calls[0] as unknown as [string, RequestInit];
  }

  it("sends one ingest call per inbound message with the key header and hashed project identity", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    await trackShipmasUser("+15550000001");
    await trackShipmasUser("+15550000001");

    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = lastCall();
    expect(url).toBe("https://app.merryshipmas.com/api/v1/public/users");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "X-MS-Ingest-Key": "test-ingest-key" });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ project_id: "santa-protocol", channel: "linq" });
    expect(body.hashed_person_id).toMatch(/^u_[a-f0-9]{24}$/);
    expect(body.hashed_person_id).not.toContain("15550000001");
  });

  it("defaults project_id to santa-protocol when MS_PROJECT_ID is unset", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    await trackShipmasUser("+15550000001");

    const body = JSON.parse(String(lastCall()[1].body)) as Record<string, unknown>;
    expect(body.project_id).toBe("santa-protocol");
  });

  it("treats a blank MS_PROJECT_ID as unset and falls back to the default", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    process.env.MS_PROJECT_ID = "   ";
    await trackShipmasUser("+15550000001");

    const body = JSON.parse(String(lastCall()[1].body)) as Record<string, unknown>;
    expect(body.project_id).toBe("santa-protocol");
  });

  it("uses MS_PROJECT_ID from the env when set, and scopes the hash to that project", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    process.env.MS_PROJECT_ID = "custom-project";
    await trackShipmasUser("+15550000001");

    const body = JSON.parse(String(lastCall()[1].body)) as Record<string, unknown>;
    expect(body.project_id).toBe("custom-project");
    expect(body.hashed_person_id).toMatch(/^u_[a-f0-9]{24}$/);

    // Same sender under the default project must hash differently.
    process.env.MS_PROJECT_ID = "";
    await trackShipmasUser("+15550000001");
    const defaultBody = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]!.body as string)) as Record<string, unknown>;
    expect(defaultBody.project_id).toBe("santa-protocol");
    expect(defaultBody.hashed_person_id).not.toBe(body.hashed_person_id);
  });

  it("sends nothing when the key is empty", async () => {
    process.env.MS_INGEST_KEY = "";
    await trackShipmasUser("+15550000001");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("skips quietly when MS_INGEST_KEY is unset: no fetch, no console output", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await trackShipmasUser("+15550000001");

    expect(fetch).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("never logs or transmits the raw phone number, even when the ingest request fails", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    vi.mocked(fetch).mockRejectedValue(new TypeError("fetch failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const phone = "+15550000001";

    await trackShipmasUser(phone);

    // Failure path logs a safe warning, never the raw number.
    expect(warn).toHaveBeenCalledTimes(1);
    for (const spy of [warn, errorSpy, log]) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain("15550000001");
        expect(JSON.stringify(call)).not.toContain(phone);
      }
    }
    // The request itself only carries the keyed hash.
    const [, init] = lastCall();
    expect(String(init.body)).not.toContain("15550000001");
    expect(JSON.stringify(init.headers)).not.toContain("15550000001");
  });

  it("does not log anything on the success path", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await trackShipmasUser("+15550000001");

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("sends nothing when the sender is empty", async () => {
    process.env.MS_INGEST_KEY = "test-ingest-key";
    await trackShipmasUser("");
    await trackShipmasUser("   ");
    expect(fetch).not.toHaveBeenCalled();
  });
});
