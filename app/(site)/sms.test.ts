import { describe, expect, it } from "vitest";
import { buildSmsHref, formatPhone, maskPhone, readGameCode, readJoinNumber } from "./sms";

describe("sms link", () => {
  it("accepts an E.164 join number and rejects anything else", () => {
    expect(readJoinNumber("+447700900123")).toBe("+447700900123");
    expect(readJoinNumber("07700900123")).toBeNull();
    expect(readJoinNumber(undefined)).toBeNull();
  });

  it("builds the iPhone sms href with a bare JOIN body", () => {
    expect(buildSmsHref("+447700900123")).toBe("sms:+447700900123&body=JOIN");
  });

  it("carries no game code or other prefill beyond JOIN", () => {
    const href = buildSmsHref("+15551230000");
    expect(href).toBe("sms:+15551230000&body=JOIN");
    expect(href).not.toContain("?");
    expect(href.endsWith("&body=JOIN")).toBe(true);
  });

  it("still validates game codes for open games", () => {
    expect(readGameCode("AB12")).toBe("AB12");
    expect(readGameCode("no spaces")).toBeNull();
    expect(readGameCode(null)).toBeNull();
  });

  it("masks the line and keeps the last three digits", () => {
    expect(maskPhone("+447700900123")).toBe("+44 •••• •• 123");
    expect(maskPhone("+15551230000")).toBe("+1 •••• •• 000");
    expect(maskPhone("+447700900123")).not.toContain("7700900");
  });
});

describe("formatPhone", () => {
  it("groups the published Santa line readably without hiding digits", () => {
    expect(formatPhone("+447700900000")).toBe("+44 7700 900 000");
    expect(formatPhone("+15551230000")).toBe("+1 555 123 0000");
    expect(formatPhone("+447700900000")).toContain("7700");
  });
});
