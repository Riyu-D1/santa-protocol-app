import { describe, expect, it } from "vitest";
import { enforceGiftMessage, formatGiftIdeasMessage, sentenceCount, stripMarkdown } from "./format";

describe("gift idea message format", () => {
  it("writes a plain numbered list with prices in British English", () => {
    const message = formatGiftIdeasMessage([
      { title: "**Wool** walking socks", est_price_minor: 1200, currency: "gbp" },
      { title: "Pocket sketchbook", est_price_minor: 850, currency: "GBP" },
      { title: "[Espresso cups](https://example.com/invented)", est_price_minor: 1500, currency: "gbp" },
      { title: "Extra idea that stays off the bubble", est_price_minor: 400, currency: "gbp" },
      { title: "Fifth idea", est_price_minor: 300, currency: "gbp" }
    ]);

    expect(message).toBe(
      [
        "Three ideas under the budget, and jolly good ones. Text STOP if you want to leave.",
        "1. Wool walking socks, £12.00",
        "2. Pocket sketchbook, £8.50",
        "3. Espresso cups, £15.00"
      ].join("\n")
    );
    expect(message).not.toContain("**");
    expect(message).not.toContain("http");
    expect(message).not.toContain("Fourth");
    expect(message).not.toContain("Fifth");
    expect(sentenceCount(message)).toBe(2);
    expect(stripMarkdown("favourite colour")).toBe("favourite colour");
  });

  it("keeps at most one allowed emoji in the bubble", () => {
    const message = formatGiftIdeasMessage([
      { title: "Socks 🎁 and 🎅 and 😀", est_price_minor: 500, currency: "gbp" },
      { title: "Mug 🎄", est_price_minor: 400, currency: "gbp" }
    ]);

    expect(message).toContain("🎁");
    expect(message).not.toContain("🎅");
    expect(message).not.toContain("😀");
    expect(message).not.toContain("🎄");
    expect(sentenceCount(message)).toBeLessThanOrEqual(2);
  });

  it("strips a drifted model bubble back to the budget list", () => {
    const ideas = [
      { title: "Wool socks", est_price_minor: 1200, currency: "gbp" },
      { title: "Sketchbook", est_price_minor: 800, currency: "gbp" }
    ];
    const drifted = enforceGiftMessage("**Wow** 🎁 🎅 see https://example.com/nope\n1. Wool socks, £90.00", ideas);
    expect(drifted).toContain("£12.00");
    expect(drifted).not.toContain("http");
    expect(drifted).not.toContain("**");
    expect(sentenceCount(drifted)).toBeLessThanOrEqual(2);
  });

  it("still offers STOP when nothing fitted", () => {
    const message = formatGiftIdeasMessage([]);
    expect(message).toBe(
      "Nothing fitted the budget, I'm afraid. Text STOP if you want to leave."
    );
    expect(sentenceCount(message)).toBe(2);
  });
});
