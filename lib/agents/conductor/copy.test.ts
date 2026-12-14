import { describe, expect, it } from "vitest";
import { allowedEmoji, copy, dmStageCopy, joinClosedCopy, fixedCopyValues } from "./copy";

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

  it("tells a joining player what this is, what to do now, and when the draw happens", () => {
    const welcome = copy.welcome("ABCD");
    expect(welcome).toContain("Secret Santa ABCD");
    expect(welcome).toContain("one step at a time");
    expect(welcome).toContain("STOP");

    expect(copy.joinNextSteps).toContain("Nothing to reply yet");
    expect(copy.joinNextSteps).toContain("Vote once");
    expect(copy.joinNextSteps).toContain("the draw happens as soon as everyone has voted");
  });

  it("tells a host how friends join, how many players are needed, and when the draw happens", () => {
    const welcome = copy.zeroSignupWelcome("ABCD");
    expect(welcome).toContain("hosting Secret Santa ABCD");
    expect(welcome).toContain("JOIN ABCD");
    expect(welcome).toContain("this number");
    expect(welcome).not.toMatch(/(?:https?:\/\/|www\.)/i);

    expect(copy.zeroSignupNextSteps).toContain("three players including you");
    expect(copy.zeroSignupNextSteps).toContain("group chat and budget poll");
    expect(copy.zeroSignupNextSteps).toContain("the draw happens as soon as everyone votes");
  });

  it("uses a clear recovery reply for an unknown JOIN code", () => {
    expect(copy.joinUnknown).toBe("I couldn't find that game. Check the code and text JOIN CODE, or text JOIN to start your own.");
  });

  it("reminds an existing player of their code and the next step without creating copy for a second game", () => {
    const text = copy.joinReminder("WXYZ");
    expect(text).toContain("already in WXYZ");
    expect(text).toContain("nothing to reply yet");
    expect(text).toContain("JOIN WXYZ");
    expect(text).toContain("the draw happens as soon as everyone votes");
    expect(text).not.toMatch(/(?:https?:\/\/|www\.)/i);
  });

  it("names the draw moment and each following stage in plain words", () => {
    expect(copy.pollIntro).toContain("tap the poll, or reply 10, 20 or 30");
    expect(copy.pollIntro).toContain("the draw happens as soon as everyone votes");
    expect(copy.pollIntro).toContain("Voting closes 10 minutes after it opens");
    expect(copy.namesDrawn).toContain("The draw is done");
    expect(copy.namesDrawn).toContain("names stay secret");
    expect(copy.interviewsStarted).toContain("Interviewer is messaging you privately");
    expect(copy.collecting).toContain("Step 4");
    expect(copy.ready).toContain("Step 5");
    expect(copy.santaGroupReveal).toContain("gift exchange is complete");
  });

  it("explains closed joins in plain words", () => {
    expect(joinClosedCopy("DRAFT")).toContain("not open yet");
    expect(joinClosedCopy("POLLING")).toContain("Voting has already started");
    expect(joinClosedCopy("LOCKED")).toContain("Voting has closed");
    expect(joinClosedCopy("DRAWN")).toContain("draw is done");
    expect(joinClosedCopy("REVEALED")).toContain("gift exchange is complete");
    expect(joinClosedCopy("CLOSED")).toContain("joining is closed");
  });

  it("gives stage-specific DM guidance before and after the interview", () => {
    expect(dmStageCopy("OPEN")).toContain("joining stage");
    expect(dmStageCopy("POLLING")).toContain("budget-vote stage");
    expect(dmStageCopy("POLLING")).toContain("Voting closes 10 minutes after it opens");
    expect(dmStageCopy("POLLING")).toContain("reply 10, 20 or 30");
    expect(dmStageCopy("LOCKED")).toContain("draw stage");
    expect(dmStageCopy("COLLECTING")).toContain("gift-ideas and payment stage");
    expect(dmStageCopy("READY")).toContain("final stage");
    expect(dmStageCopy("REVEALED")).toContain("gift exchange is complete");
    expect(dmStageCopy("DRAWN")).toContain("draw just finished");
    expect(dmStageCopy("INTERVIEWING")).toBeNull();
  });
});
