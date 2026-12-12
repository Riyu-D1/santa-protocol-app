import { describe, expect, it } from "vitest";
import { buildSmsHref, joinBody, maskPhone, readGameCode, readJoinNumber } from "./sms";

describe("sms link", () => {
  it("accepts an E.164 join number and rejects anything else", () => {
    expect(readJoinNumber("+447700900123")).toBe("+447700900123");
    expect(readJoinNumber("07700900123")).toBeNull();
    expect(readJoinNumber(undefined)).toBeNull();
  });

  it("builds one cross-platform sms href with the open code", () => {
    expect(joinBody("AB12")).toBe("JOIN AB12");
    expect(buildSmsHref("+447700900123", "AB12")).toBe("sms:+447700900123?&body=JOIN%20AB12");
  });

  it("omits a code when no game is open", () => {
    expect(readGameCode("no spaces")).toBeNull();
    expect(buildSmsHref("+15551230000", null)).toBe("sms:+15551230000?&body=JOIN");
  });

  it("masks the line and keeps the last three digits", () => {
    expect(maskPhone("+447700900123")).toBe("+44 •••• •• 123");
    expect(maskPhone("+15551230000")).toBe("+1 •••• •• 000");
    expect(maskPhone("+447700900123")).not.toContain("7700900");
  });
});
