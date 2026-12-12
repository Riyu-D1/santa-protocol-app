import { describe, expect, it } from "vitest";
import { handleHash, handleLast4, maskHandle, normaliseHandle, containsHandleShape, redactLogText } from "./index";

describe("normaliseHandle (final spec 2.7)", () => {
  it("normalises phone formatting noise to E.164 shape", () => {
    expect(normaliseHandle("+1 (555) 010-1234")).toBe("+15550101234");
    expect(normaliseHandle("  +44 7700 900123  ")).toBe("+447700900123");
  });

  it("lowercases email handles", () => {
    expect(normaliseHandle("Alice@Example.COM")).toBe("alice@example.com");
  });

  it("never invents country codes", () => {
    expect(normaliseHandle("07700900123")).toBe("07700900123");
  });
});

describe("handleHash", () => {
  it("is deterministic, salted and handle-shape agnostic", () => {
    expect(handleHash("+15550101234")).toBe(handleHash("+1 (555) 010-1234"));
    expect(handleHash("+15550101234")).not.toBe(handleHash("+15550101235"));
    expect(handleHash("+15550101234")).toMatch(/^[0-9a-f]{64}$/);
    expect(handleHash("+15550101234", "salt-a")).not.toBe(handleHash("+15550101234", "salt-b"));
  });

  it("distinguishes email handles instead of colliding them", () => {
    expect(handleHash("alice@example.com")).not.toBe(handleHash("bob@example.com"));
  });

  it("does not embed the raw handle", () => {
    expect(handleHash("+15550101234")).not.toContain("5550101234");
  });
});

describe("handleLast4 / maskHandle", () => {
  it("extracts the last 4 digits for phones", () => {
    expect(handleLast4("+1 (555) 010-1234")).toBe("1234");
  });

  it("masks without revealing the full handle", () => {
    const masked = maskHandle("+15550101234");
    expect(masked).not.toContain("5550101");
    expect(masked).toContain("1234");
  });
});

describe("redactLogText (spec 2.7: never a full handle in logs)", () => {
  it("redacts E.164 numbers", () => {
    const redacted = redactLogText("player +15550101234 joined");
    expect(redacted).not.toContain("+15550101234");
  });

  it("redacts email handles", () => {
    const redacted = redactLogText("sender alice@example.com texted");
    expect(redacted).not.toContain("alice@example.com");
  });

  it("grep test: no E.164 or email shapes survive redaction", () => {
    const samples = [
      "inbound from +447700900123 at noon",
      "player alice@example.org said hi",
      "dm to +15550101234 failed",
      "no handles here at all"
    ];
    for (const sample of samples) {
      expect(containsHandleShape(redactLogText(sample))).toBe(false);
    }
  });

  it("containsHandleShape detects leaks", () => {
    expect(containsHandleShape("call +15550101234 now")).toBe(true);
    expect(containsHandleShape("mail alice@example.com")).toBe(true);
    expect(containsHandleShape("nothing sensitive")).toBe(false);
  });
});
