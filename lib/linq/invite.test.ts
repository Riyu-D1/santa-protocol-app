import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJoinSmsHref, contactCardUrl, inviteUrl, maskPhone, normaliseGameCode, santaLineNumber } from "./invite";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("inviteUrl", () => {
  it("builds an absolute invite URL with a canonical uppercase code", () => {
    expect(inviteUrl("ab12", "https://santa.example/")).toBe("https://santa.example/j/AB12");
  });

  it("uses NEXT_PUBLIC_APP_URL when no base is passed", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://santa.example");
    expect(inviteUrl("NOEL")).toBe("https://santa.example/j/NOEL");
  });

  it("returns null for an invalid code or unusable base URL", () => {
    expect(inviteUrl("no spaces", "https://santa.example")).toBeNull();
    expect(inviteUrl("AB12", "ftp://santa.example")).toBeNull();
    expect(inviteUrl("AB12", "")).toBeNull();
  });
});

describe("contactCardUrl", () => {
  it("builds an absolute contact card URL", () => {
    expect(contactCardUrl("https://santa.example/base-path")).toBe("https://santa.example/api/contact.vcf");
  });

  it("returns null when the app URL is missing", () => {
    expect(contactCardUrl("")).toBeNull();
  });
});

describe("buildJoinSmsHref", () => {
  it("uses the combined query form understood by iOS and Android", () => {
    expect(buildJoinSmsHref("+447700900123", "ab12")).toBe("sms:+447700900123?&body=JOIN%20AB12");
  });

  it("returns null rather than inventing a number or accepting a bad code", () => {
    expect(buildJoinSmsHref(undefined, "AB12")).toBeNull();
    expect(buildJoinSmsHref("07700900123", "AB12")).toBeNull();
    expect(buildJoinSmsHref("+447700900123", "bad code")).toBeNull();
  });
});

describe("santaLineNumber", () => {
  it("prefers the configured Linq line and falls back to the public join line", () => {
    expect(santaLineNumber("+447700900123", "+447700900999")).toBe("+447700900123");
    expect(santaLineNumber("not-a-phone", "+447700900999")).toBe("+447700900999");
    expect(santaLineNumber("", "")).toBeNull();
  });
});

describe("normaliseGameCode and maskPhone", () => {
  it("canonicalises valid game codes", () => {
    expect(normaliseGameCode(" ab12 ")).toBe("AB12");
    expect(normaliseGameCode("ab-12")).toBe("AB-12");
    expect(normaliseGameCode("ab_12")).toBeNull();
  });

  it("masks the middle of a phone number", () => {
    const masked = maskPhone("+447700900123");
    expect(masked).toBe("+44 •••• •• 123");
    expect(masked).not.toContain("7700900");
  });
});
