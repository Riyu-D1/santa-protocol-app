import { describe, expect, it } from "vitest";
import { classifyTrustKeyword, isOptOutKeyword } from "./keywords";

describe("classifyTrustKeyword", () => {
  it("classifies every opt-out keyword", () => {
    for (const word of ["STOP", "stop", "Stop", "STOPALL", "UNSUBSCRIBE", "END", "QUIT"]) {
      expect(classifyTrustKeyword(word)).toBe("stop");
    }
  });

  it("tolerates whitespace and trailing punctuation", () => {
    expect(classifyTrustKeyword("  stop  ")).toBe("stop");
    expect(classifyTrustKeyword("STOP!")).toBe("stop");
    expect(classifyTrustKeyword("stop.")).toBe("stop");
  });

  it("classifies opt-back-in keywords", () => {
    expect(classifyTrustKeyword("START")).toBe("start");
    expect(classifyTrustKeyword("unstop")).toBe("start");
  });

  it("classifies HELP", () => {
    expect(classifyTrustKeyword("help")).toBe("help");
    expect(classifyTrustKeyword("HELP")).toBe("help");
  });

  it("classifies DELETE ME variants", () => {
    expect(classifyTrustKeyword("DELETE ME")).toBe("delete_me");
    expect(classifyTrustKeyword("delete me")).toBe("delete_me");
    expect(classifyTrustKeyword("delete my data")).toBe("delete_me");
  });

  it("never matches prose or compound commands", () => {
    expect(classifyTrustKeyword("please stop the music")).toBeNull();
    expect(classifyTrustKeyword("cancel game")).toBeNull();
  });

  it("does not consume bare CANCEL — reserved as the host game command (final spec)", () => {
    expect(classifyTrustKeyword("CANCEL")).toBeNull();
    expect(classifyTrustKeyword("cancel")).toBeNull();
    expect(classifyTrustKeyword("Cancel!")).toBeNull();
    expect(classifyTrustKeyword("can someone help me?")).toBeNull();
    expect(classifyTrustKeyword("unstoppable")).toBeNull();
    expect(classifyTrustKeyword("go ahead and start the game")).toBeNull();
  });

  it("isOptOutKeyword agrees", () => {
    expect(isOptOutKeyword("QUIT")).toBe(true);
    expect(isOptOutKeyword("hello")).toBe(false);
  });
});
