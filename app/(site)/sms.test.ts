import { describe, expect, it } from "vitest";
import { buildSmsHref, maskPhone, readGameCode, readJoinNumber, START_SMS_HREF } from "./sms";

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

  it("exposes the exact one-tap START href for the demo line", () => {
    expect(START_SMS_HREF).toBe("sms:+14157990293?&body=START");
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
