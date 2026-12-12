import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Script } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { runLiveGiftScout, type LuxorSessionLike } from "./live";
import { GIFT_SCOUT_INPUT_PATH, GIFT_SCOUT_OUTPUT_PATH, GIFT_SCOUT_SCRIPT_PATH, GIFT_SCOUT_SEARCH_SCRIPT } from "./script";
import type { GiftScoutInput } from "./types";

const encoder = new TextEncoder();

const input: GiftScoutInput = {
  wish: "likes hiking, hates clutter",
  budget: 20,
  currency: "GBP"
};

function scriptOutput(listings?: Array<Record<string, unknown>>) {
  return {
    schemaVersion: 1,
    runtime: { node: "v22.0.0", platform: "linux", arch: "x64", hostname: "sandbox-test" },
    search: {
      queries: ["hiking"],
      positiveTokens: ["hiking"],
      negativeTokens: ["clutter"],
      remoteResultCount: 0,
      dataSource: "curated fallback catalogue",
      rateSource: "fixed demo conversion rate",
      networkErrors: []
    },
    listings:
      listings ??
      [
        {
          title: "Insulated one-litre hiking bottle",
          price: 16.5,
          currency: "GBP",
          merchant: "Curated demo outdoor catalogue",
          url: "https://example.com/demo-gifts/insulated-bottle",
          reason: "Matches hiking; useful on every walk.",
          matchScore: 40,
          source: "curated-fallback-catalogue"
        },
        {
          title: "Compact titanium trail cutlery set",
          price: 14.99,
          currency: "GBP",
          merchant: "Curated demo outdoor catalogue",
          url: "https://example.com/demo-gifts/trail-cutlery",
          reason: "Matches hiking; packs away small.",
          matchScore: 38,
          source: "curated-fallback-catalogue"
        },
        {
          title: "Two-player pocket puzzle game",
          price: 8.99,
          currency: "GBP",
          merchant: "Curated demo games catalogue",
          url: "https://example.com/demo-gifts/pocket-puzzle-game",
          reason: "Best budget-compatible fallback; small enough for a coat pocket.",
          matchScore: 12,
          source: "curated-fallback-catalogue"
        }
      ]
  };
}

function makeSession(behaviour: "success" | "exec-failure" | "exec-hang" = "success") {
  const files = new Map<string, string | Uint8Array>();
  const session: LuxorSessionLike = {
    id: "luxor-session-test-123",
    writeFile: vi.fn(async (path: string, data: string | Uint8Array) => {
      files.set(path, data);
    }),
    readFile: vi.fn(async (path: string) => {
      const value = files.get(path);
      if (typeof value === "string") return encoder.encode(value);
      if (value instanceof Uint8Array) return value;
      throw new Error(`missing file ${path}`);
    }),
    exec: vi.fn(async () => {
      if (behaviour === "exec-hang") return new Promise<never>(() => undefined);
      if (behaviour === "exec-failure") {
        return {
          status: "FAILED",
          exitCode: 23,
          stdout: encoder.encode(""),
          stderr: encoder.encode("product endpoint timed out")
        };
      }
      files.set(GIFT_SCOUT_OUTPUT_PATH, JSON.stringify(scriptOutput()));
      return {
        status: "SUCCEEDED",
        exitCode: 0,
        stdout: encoder.encode("giftscout search complete: 3 listings"),
        stderr: encoder.encode("")
      };
    }),
    close: vi.fn(async () => undefined)
  };
  return { session, files };
}

function clientFor(session: LuxorSessionLike) {
  return {
    create: vi.fn(async () => session)
  };
}

describe("fixed guest search script", () => {
  it("is syntactically valid Node.js and contains no template interpolation markers", () => {
    expect(() => new Script(GIFT_SCOUT_SEARCH_SCRIPT)).not.toThrow();
    expect(GIFT_SCOUT_SEARCH_SCRIPT).not.toContain("${");
  });

  it("executes offline against the embedded fallback catalogue and returns three items under budget", () => {
    const directory = mkdtempSync(join(tmpdir(), "giftscout-script-test-"));
    try {
      const inputPath = join(directory, "input.json");
      const outputPath = join(directory, "results.json");
      writeFileSync(inputPath, JSON.stringify({ wish: input.wish, budget: input.budget, currency: input.currency }));
      const harness = `
        const fs = require("node:fs");
        const inputPath = process.env.GIFT_SCOUT_TEST_INPUT;
        const outputPath = process.env.GIFT_SCOUT_TEST_OUTPUT;
        global.fetch = async () => { throw new Error("offline test harness"); };
        const script = ${JSON.stringify(GIFT_SCOUT_SEARCH_SCRIPT)}
          .replaceAll("/home/tenki/giftscout-input.json", inputPath)
          .replaceAll("/home/tenki/giftscout-results.json", outputPath);
        eval(script);
      `;
      const run = spawnSync(process.execPath, ["-e", harness], {
        encoding: "utf8",
        timeout: 5_000,
        env: {
          ...process.env,
          GIFT_SCOUT_TEST_INPUT: inputPath,
          GIFT_SCOUT_TEST_OUTPUT: outputPath
        }
      });

      expect(run.status, run.stderr).toBe(0);
      const output = JSON.parse(readFileSync(outputPath, "utf8")) as {
        listings: Array<{ price: number; title: string }>;
        search: { dataSource: string };
      };
      expect(output.listings).toHaveLength(3);
      expect(output.listings.every((listing) => listing.price <= input.budget)).toBe(true);
      expect(output.search.dataSource).toContain("curated fallback");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("live Luxor Gift Scout adapter with a mocked LuxorSandbox client", () => {
  it("returns three listings under budget and terminates the session", async () => {
    const { session, files } = makeSession();
    const client = clientFor(session);
    const consoleSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);

    const result = await runLiveGiftScout(input, { clientFactory: () => client });

    expect(result.mode).toBe("live");
    expect(result.sessionId).toBe(session.id);
    expect(result.error).toBeUndefined();
    expect(result.listings).toHaveLength(3);
    expect(result.listings.every((listing) => listing.price <= input.budget)).toBe(true);
    expect(client.create).toHaveBeenCalledWith(
      expect.objectContaining({
        cpuCores: 2,
        memoryMb: 4096,
        allowOutbound: true,
        maxDurationMs: 120000,
        metadata: { app: "santa-protocol" }
      })
    );
    expect(session.exec).toHaveBeenCalledWith(
      "node",
      expect.objectContaining({ args: [GIFT_SCOUT_SCRIPT_PATH] })
    );
    expect(files.get(GIFT_SCOUT_SCRIPT_PATH)).toBe(GIFT_SCOUT_SEARCH_SCRIPT);
    expect(session.close).toHaveBeenCalledTimes(1);
    expect(result.steps.find((step) => step.name === "exec_search")?.exitCode).toBe(0);
    expect(result.steps.map((step) => step.name)).toEqual([
      "create_sandbox",
      "write_script",
      "write_input",
      "exec_search",
      "read_results",
      "terminate"
    ]);
    expect(result.explanation).toContain("no shell");
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("passes user input only through the JSON data file, never through the exec command or args", async () => {
    const hostileWish = "likes hiking; $(touch /tmp/pwned) && cat $LUXOR_API_KEY";
    const { session, files } = makeSession();
    const client = clientFor(session);

    await runLiveGiftScout({ ...input, wish: hostileWish }, { clientFactory: () => client });

    const execCall = vi.mocked(session.exec).mock.calls[0];
    expect(execCall?.[0]).toBe("node");
    expect(JSON.stringify(execCall)).not.toContain(hostileWish);
    expect(JSON.stringify(execCall)).not.toContain("touch /tmp/pwned");

    const inputWrite = vi.mocked(session.writeFile).mock.calls.find((call) => call[0] === GIFT_SCOUT_INPUT_PATH);
    expect(String(inputWrite?.[1])).toContain(hostileWish);
    expect(JSON.parse(String(inputWrite?.[1]))).toMatchObject({ wish: hostileWish, budget: 20, currency: "GBP" });
    expect(files.get(GIFT_SCOUT_SCRIPT_PATH)).toBe(GIFT_SCOUT_SEARCH_SCRIPT);
  });

  it("explains the first exec failure and still terminates the session", async () => {
    const { session } = makeSession("exec-failure");
    const client = clientFor(session);

    const result = await runLiveGiftScout(input, { clientFactory: () => client });

    expect(result.listings).toEqual([]);
    expect(result.error).toMatchObject({ step: "exec_search", exitCode: 23 });
    expect(result.error?.stderrSummary).toContain("product endpoint timed out");
    expect(result.explanation).toContain("First failure: exec search");
    expect(result.steps.find((step) => step.name === "terminate")?.status).toBe("ok");
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("explains an exec timeout and still terminates the session", async () => {
    const { session } = makeSession("exec-hang");
    const client = clientFor(session);

    const result = await runLiveGiftScout(input, { clientFactory: () => client, timeoutMs: 35 });

    expect(result.error?.step).toBe("exec_search");
    expect(result.error?.message).toContain("Timed out");
    expect(result.explanation).toContain("First failure: exec search");
    expect(result.steps.find((step) => step.name === "terminate")?.status).toBe("ok");
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("never exposes the Luxor API key in the result or server logs", async () => {
    const secret = "lx_testsecret123";
    const original = process.env.LUXOR_API_KEY;
    process.env.LUXOR_API_KEY = secret;
    const { session } = makeSession();
    session.exec = vi.fn(async () => ({
      status: "FAILED",
      exitCode: 42,
      stdout: encoder.encode(""),
      stderr: encoder.encode(`failed with credential ${secret}`)
    }));
    const client = clientFor(session);
    const consoleSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);

    try {
      const result = await runLiveGiftScout(input, { clientFactory: () => client });
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(JSON.stringify(result)).toContain("[redacted]");
      expect(consoleSpy.mock.calls.flat().join(" ")).not.toContain(secret);
    } finally {
      consoleSpy.mockRestore();
      if (original === undefined) delete process.env.LUXOR_API_KEY;
      else process.env.LUXOR_API_KEY = original;
    }
  });
});
