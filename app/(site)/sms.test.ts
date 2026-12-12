import { describe, expect, it } from "vitest";
import { buildSmsHref, maskPhone, readGameCode, readJoinNumber } from "./sms";

describe("sms link", () => {
  it("accepts an E.164 join number and rejects anything else", () => {
    expect(readJoinNumber("+447700900123")).toBe("+447700900123");
    expect(readJoinNumber("07700900123")).toBeNull();
    expect(readJoinNumber(undefined)).toBeNull();
  });

  it("builds the cross-platform sms href with a bare JOIN body", () => {
    expect(buildSmsHref("+447700900123")).toBe("sms:+447700900123?&body=JOIN");
  });

  it("carries no game code or other prefill beyond JOIN, in the Android-and-iOS shape", () => {
    const href = buildSmsHref("+15551230000");
    expect(href).toBe("sms:+15551230000?&body=JOIN");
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
