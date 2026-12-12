import { describe, expect, it } from "vitest";
import {
  fanoutPrefix,
  messagingProviderName,
  numberedPollText,
  parseNumberPool,
  stickySenderNumber
} from "./provider";

describe("messaging provider primitives", () => {
  it("selects linq by default and validates explicit provider names", () => {
    expect(messagingProviderName({})).toBe("linq");
    expect(messagingProviderName({ MESSAGING_PROVIDER: "twilio" })).toBe("twilio");
    expect(messagingProviderName({ MESSAGING_PROVIDER: "fake" })).toBe("fake");
    expect(() => messagingProviderName({ MESSAGING_PROVIDER: "pigeon" })).toThrow("Unsupported MESSAGING_PROVIDER");
  });

  it("parses sender pools and keeps assignment sticky for a game key", () => {
    const pool = parseNumberPool("+15550001000,+15550001001", "+15550001001,+15550001002");
    expect(pool).toEqual(["+15550001000", "+15550001001", "+15550001002"]);
    const chosen = stickySenderNumber(pool, "game-123");
    expect(chosen).toBeTruthy();
    expect(stickySenderNumber(pool, "game-123")).toBe(chosen);
    expect(stickySenderNumber(pool, "another-game")).toMatch(/^\+1555000100[0-2]$/);
    expect(stickySenderNumber([], "game-123")).toBeUndefined();
  });

  it("formats numbered poll fallback and fan-out prefixes", () => {
    expect(numberedPollText("Budget?", ["$10", "$20"])).toBe("Budget?\n1. $10\n2. $20\nReply with the number of your choice.");
    expect(numberedPollText("Budget?", ["$10"], false)).not.toContain("Budget?");
    expect(fanoutPrefix("ABCD", "Sam")).toBe("[Santa · ABCD] Sam: ");
    expect(fanoutPrefix()).toBe("[Santa] ");
  });
});
