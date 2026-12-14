import { describe, expect, it } from "vitest";
import { parseCasualCommand } from "./commands";

describe("parseCasualCommand", () => {
  it("parses exact command words case-insensitively and with punctuation", () => {
    expect(parseCasualCommand("HELP")).toBe("help");
    expect(parseCasualCommand("help!")).toBe("help");
    expect(parseCasualCommand("  status?  ")).toBe("status");
    expect(parseCasualCommand("STOP")).toBe("stop");
    expect(parseCasualCommand("leave")).toBe("stop");
  });

  it("parses casual multi-word phrases only when the whole text is the phrase", () => {
    expect(parseCasualCommand("what do i do")).toBe("help");
    expect(parseCasualCommand("how does this work")).toBe("help");
    expect(parseCasualCommand("where are we")).toBe("status");
    expect(parseCasualCommand("what's happening?")).toBe("status");
    expect(parseCasualCommand("whats next")).toBe("status");
    expect(parseCasualCommand("unsubscribe")).toBe("stop");
    expect(parseCasualCommand("opt out")).toBe("stop");
  });

  it("never typo-corrects ordinary words into commands, because wishes must win", () => {
    expect(parseCasualCommand("statue")).toBeNull();
    expect(parseCasualCommand("hlep")).toBeNull();
    expect(parseCasualCommand("statsu")).toBeNull();
    expect(parseCasualCommand("stpo")).toBeNull();
    expect(parseCasualCommand("leeave")).toBeNull();
  });

  it("never swallows plausible names, wishes or interview answers", () => {
    expect(parseCasualCommand("Eve")).toBeNull();
    expect(parseCasualCommand("blue")).toBeNull();
    expect(parseCasualCommand("socks")).toBeNull();
    expect(parseCasualCommand("help me pick a bike for my brother")).toBeNull();
    expect(parseCasualCommand("i love status update videos")).toBeNull();
    expect(parseCasualCommand("statu5")).toBeNull();
    expect(parseCasualCommand("help2")).toBeNull();
  });

  it("ignores emoji and extra whitespace", () => {
    expect(parseCasualCommand("help 🎅")).toBe("help");
    expect(parseCasualCommand("  where   are   we  ")).toBe("status");
  });
});
