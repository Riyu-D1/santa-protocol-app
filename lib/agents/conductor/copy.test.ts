import { describe, expect, it } from "vitest";
import { allowedEmoji, fixedCopyValues } from "./copy";

function sentenceCount(text: string): number {
  return (text.match(/[.!?](?:\s|$)/g) ?? []).length;
}

function emojiCharacters(text: string): string[] {
  return text.match(/\p{Extended_Pictographic}/gu) ?? [];
}

describe("iMessage copy rules", () => {
  it.each(fixedCopyValues.map((text, index) => [index, text] as const))(
    "fixed text %# is short, plain and uses at most one approved emoji",
    (_index, text) => {
      expect(text.length).toBeLessThanOrEqual(160);
      expect(sentenceCount(text)).toBeLessThanOrEqual(2);
      expect(text).not.toContain("**");
      const emojis = emojiCharacters(text);
      expect(emojis.length).toBeLessThanOrEqual(1);
      expect(emojis.every((emoji) => (allowedEmoji as readonly string[]).includes(emoji))).toBe(true);
    }
  );
});
