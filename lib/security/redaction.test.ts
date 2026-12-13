import { describe, expect, it } from "vitest";
import { redactText } from "./redaction";

describe("redactText", () => {
  it("never stores the full text and masks phone-shaped digit strings", () => {
    const text = "call +15550000001 about the secret wish";
    const redacted = redactText(text);
    expect(redacted).not.toContain(text);
    expect(redacted).not.toContain("15550000001");
    expect(redacted.length).toBeLessThan(text.length);
    expect(redactText("hello")).not.toContain("hello");
  });
});
