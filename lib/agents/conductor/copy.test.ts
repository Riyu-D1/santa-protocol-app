import { describe, expect, it } from "vitest";
import { allowedEmoji, copy, fixedCopyValues } from "./copy";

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

  it("uses the required friendly reply for an unknown JOIN code", () => {
    expect(copy.joinUnknown).toBe("I couldn't find that game, I'm afraid. Text JOIN to start your own.");
  });

  it("puts the game code and JOIN instructions in the no-link zero-signup welcome", () => {
    const text = copy.zeroSignupWelcome("ABCD");
    expect(text).toContain("ABCD");
    expect(text).toContain("host");
    expect(text).toContain(`JOIN ABCD`);
    expect(text).toContain("this number");
    expect(text).toContain("group chat");
    expect(text).toContain("STOP");
    expect(text).not.toMatch(/(?:https?:\/\/|www\.)/i);
  });

  it("tells a new player that this chat will ask for a gift", () => {
    expect(copy.welcome).toContain("you're in");
    expect(copy.welcome).toContain("gift");
    expect(copy.welcome).toContain("STOP");
    expect(copy.welcome).not.toMatch(/(?:https?:\/\/|www\.)/i);
  });

  it("reminds an existing player of their code without creating copy for a second game", () => {
    const text = copy.joinReminder("WXYZ");
    expect(text).toContain("already in WXYZ");
    expect(text).toContain("JOIN WXYZ");
    expect(text).toContain("group chat");
    expect(text).toContain("STOP");
    expect(text).not.toMatch(/(?:https?:\/\/|www\.)/i);
  });
});
