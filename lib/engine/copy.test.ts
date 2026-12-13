import { describe, expect, it } from "vitest";
import { copy, helpCopy } from "./copy";

const ALLOWED_EMOJI = new Set(["🎅", "🎁", "🤫", "✅", "🎄"]);

function copyStrings(): Array<[string, string]> {
  const generated: Array<[string, string]> = [
    ["helpCopyGuest", helpCopy(false, "help@example.test")],
    ["helpCopyHost", helpCopy(true, "help@example.test")]
  ];
  return generated.concat(Object.entries(copy).map(([key, value]) => {
    if (typeof value === "function") {
      const samples: unknown[] = {
        hostShare: ["ABC234", "+15550001000", null],
        playersList: [2, ["Alice", "Bob"]],
        statusOpen: [["Alice", "Bob"]],
        assignment: ["Alice", "£20", "books; tea", "24 December 2026"],
        wishesList: [["books", "tea"]],
        budgetSet: [2500, "GBP"],
        budgetChanged: [2500, "GBP"],
        forwardedWish: ["Alice", "a paperback"],
        forwardedWishClear: ["Alice"],
        exclusionSet: ["Alice", "Bob"],
        exclusionRemoved: ["Alice", "Bob"],
        viewerLink: ["https://example.test/live/ABC234?k=abc123"]
      }[key] ?? ["Sample"];
      return [key, (value as (...args: never[]) => string)(...(samples as never[]))];
    }
    return [key, value];
  }));
}

function sentenceCount(text: string): number {
  return (text.match(/[.!?]+(?=\s|$)/g) ?? []).length;
}

describe("conversation copy lint", () => {
  it.each(copyStrings())("%s is at most two sentences", (_key, text) => {
    expect(sentenceCount(text)).toBeLessThanOrEqual(2);
  });

  it.each(copyStrings())("%s uses only approved emoji at most once", (_key, text) => {
    const emoji = text.match(/[\p{Extended_Pictographic}]/gu) ?? [];
    expect(emoji.length).toBeLessThanOrEqual(1);
    for (const mark of emoji) expect(ALLOWED_EMOJI.has(mark)).toBe(true);
  });

  it.each(copyStrings())("%s has no markdown or links", (key, text) => {
    expect(text).not.toMatch(/[*_`#[\]]/u);
    if (key !== "viewerLink") expect(text).not.toMatch(/https?:\/\//u);
  });

  it.each(copyStrings())("%s ends long replies with help or leave guidance", (_key, text) => {
    if (text.length > 100) {
      expect(text).toMatch(/(HELP for help|STOP to opt out|LEAVE to leave)\.?$/i);
    }
  });
});
