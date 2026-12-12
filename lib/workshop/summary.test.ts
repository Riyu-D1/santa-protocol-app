import { describe, expect, it } from "vitest";
import { isPublicWorkshopSummary, workshopSummary } from "./summary";

describe("workshop summaries", () => {
  it("keeps counts and hides pairs, phones and wish text", () => {
    const lines = [
      workshopSummary("join", 3),
      workshopSummary("group_created", null),
      workshopSummary("player_added", 2),
      workshopSummary("wishlist", 2),
      workshopSummary("search", 4),
      workshopSummary("draw", 3),
      workshopSummary("budget", null),
      workshopSummary("payment", 1)
    ];
    for (const line of lines) expect(isPublicWorkshopSummary(line)).toBe(true);
    const packed = lines.join(" ");
    expect(packed).toContain("4 candidates");
    expect(packed).toContain("Names stay hidden");
    expect(packed).toContain("Contents stay private");
    expect(packed).not.toMatch(/gives to|\+\d|https?:/);
  });

  it("rejects leaks", () => {
    expect(isPublicWorkshopSummary("Ada gives to Ben")).toBe(false);
    expect(isPublicWorkshopSummary("Call +447700900111 now")).toBe(false);
    expect(isPublicWorkshopSummary('They want "a red bicycle please"')).toBe(false);
    expect(isPublicWorkshopSummary("See https://secret.example/pair")).toBe(false);
    expect(isPublicWorkshopSummary("player 00000000-0000-4000-8000-000000000002")).toBe(false);
  });
});
