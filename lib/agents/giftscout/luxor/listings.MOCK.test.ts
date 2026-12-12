import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import { clearListingCache, findRealListings, LUXOR_HARD_TIMEOUT_MS } from "./index";
import { applyListings, parseSandboxOutput } from "./parse";
import { SANDBOX_SEARCH_SCRIPT } from "./search-script";
import type { ScoutIdea } from "../types";
import fixture from "./fixtures/sandbox-output.MOCK.json";

const ideas: ScoutIdea[] = [
  {
    title: "Wool walking socks",
    why: "They mentioned wool socks.",
    est_price_minor: 1500,
    currency: "gbp",
    url: "https://example.com/invented",
    source: "llm",
    is_mock: true
  },
  {
    title: "Board game",
    why: "A second option.",
    est_price_minor: 1500,
    currency: "gbp",
    url: null,
    source: "llm",
    is_mock: true
  }
];

describe("Luxor listing search", () => {
  beforeEach(() => {
    clearListingCache();
  });

  it("reads the MOCK sandbox fixture and keeps only listings inside the budget", () => {
    const output = parseSandboxOutput(JSON.stringify(fixture));
    expect(output?.screenshotPath).toBe("/home/tenki/giftscout-proof.png");
    const applied = applyListings(ideas.map((idea) => ({ ...idea, url: null })), output!, 2000, "gbp");
    expect(applied[0]?.url).toBe("https://www.johnlewis.com/wool-walking-socks/p123");
    expect(applied[0]?.est_price_minor).toBe(1200);
    expect(applied[0]?.source).toBe("search");
    expect(applied[1]?.url).toBeNull();
    expect(applied[1]?.est_price_minor).toBe(1500);
  });

  it("rejects a listing that is not the UK shop page", () => {
    const output = parseSandboxOutput(
      JSON.stringify({
        opened: [],
        screenshotPath: "/home/tenki/giftscout-proof.png",
        listings: [
          {
            query: "Wool walking socks",
            url: "https://evil.example/socks",
            priceMinor: 500,
            currency: "gbp"
          }
        ]
      })
    );
    expect(output?.listings).toEqual([]);
  });

  it("returns plain ideas with url null when LUXOR_API_KEY is missing", async () => {
    let created = false;
    const logs: string[] = [];
    const result = await findRealListings(ideas, 2000, "gbp", {
      apiKey: null,
      log: (line) => logs.push(line),
      client: {
        async create() {
          created = true;
          throw new Error("should not create");
        }
      }
    });
    expect(created).toBe(false);
    expect(result.every((idea) => idea.url === null)).toBe(true);
    expect(logs.join("\n")).toContain("missing_api_key");
    expect(logs.join("\n")).toContain("url null");
  });

  it("terminates the session and drops links when the sandbox errors", async () => {
    let terminated = 0;
    const logs: string[] = [];
    const result = await findRealListings(ideas, 2000, "gbp", {
      apiKey: "lx_test",
      log: (line) => logs.push(line),
      client: {
        async create() {
          return {
            id: "sess_mock_error",
            async writeFile() {
              throw new Error("write failed lx_supersecret");
            },
            async exec() {
              return { exitCode: 1, stdout: "", stderr: "" };
            },
            async readFile() {
              return "";
            },
            async terminate() {
              terminated += 1;
            }
          };
        }
      }
    });
    expect(result.every((idea) => idea.url === null)).toBe(true);
    expect(terminated).toBe(1);
    expect(logs.join("\n")).toContain("sess_mock_error");
    expect(logs.join("\n")).not.toContain("lx_supersecret");
    expect(logs.join("\n")).toContain("redacted");
  });

  it("hits the hard timeout and still closes a late session", async () => {
    let terminated = 0;
    const result = await findRealListings(ideas, 2000, "gbp", {
      apiKey: "lx_test",
      timeoutMs: 20,
      client: {
        async create() {
          await new Promise((resolve) => setTimeout(resolve, 40));
          return {
            id: "sess_mock_timeout",
            async writeFile() {},
            async exec() {
              return { exitCode: 0, stdout: "{}", stderr: "" };
            },
            async readFile() {
              return "";
            },
            async terminate() {
              terminated += 1;
            }
          };
        }
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(result.every((idea) => idea.url === null)).toBe(true);
    expect(terminated).toBe(1);
    expect(LUXOR_HARD_TIMEOUT_MS).toBe(45_000);
  });

  it("caches one sandbox run per wish profile", async () => {
    let creates = 0;
    const client = {
      async create() {
        creates += 1;
        return {
          id: fixture.sessionId,
          async writeFile() {},
          async exec() {
            return { exitCode: 0, stdout: JSON.stringify(fixture), stderr: "" };
          },
          async readFile() {
            return "";
          },
          async terminate() {}
        };
      }
    };
    const options = { apiKey: "lx_test", simulated: true, client, wishProfileKey: "wish-profile-mock" };
    const first = await findRealListings(ideas, 2000, "gbp", options);
    const second = await findRealListings(ideas, 2000, "gbp", options);
    expect(creates).toBe(1);
    expect(second[0]?.url).toBe(first[0]?.url);
    expect(second.every((idea) => idea.is_mock)).toBe(true);
  });

  it("parses the headless search script", () => {
    const directory = mkdtempSync(join(tmpdir(), "giftscout-"));
    const script = join(directory, "giftscout-search.mjs");
    writeFileSync(script, SANDBOX_SEARCH_SCRIPT);
    execFileSync(process.execPath, ["--check", script], { stdio: "pipe" });
  });
});
