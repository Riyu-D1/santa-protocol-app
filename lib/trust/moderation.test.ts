import { describe, expect, it } from "vitest";
import { checkRateLimit, moderateText } from "./moderation";
import { createFakeDb } from "./testing/fake-db";

describe("moderateText", () => {
  it("allows normal gift chatter", () => {
    expect(moderateText("I got them a lovely scarf!").ok).toBe(true);
    expect(moderateText("size medium, likes tea").ok).toBe(true);
  });

  it("blocks hate speech", () => {
    expect(moderateText("you are a faggot").ok).toBe(false);
  });

  it("blocks self-harm abuse", () => {
    const result = moderateText("kys loser");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("self_harm_abuse");
  });

  it("blocks link spam", () => {
    expect(moderateText("https://a.com https://b.com https://c.com click now").ok).toBe(false);
    expect(moderateText("look at https://example.com this").ok).toBe(true);
  });

  it("blocks overlong text", () => {
    expect(moderateText("x".repeat(2001)).ok).toBe(false);
    expect(moderateText("x".repeat(2000)).ok).toBe(true);
  });
});

describe("checkRateLimit", () => {
  it("allows traffic under the limit and records events", async () => {
    const db = createFakeDb();
    const result = await checkRateLimit("+15550101234", db, { limit: 3 });
    expect(result.allowed).toBe(true);
    expect(await db.count("rate_limit_events")).toBe(1);
  });

  it("blocks traffic over the limit within the window", async () => {
    const db = createFakeDb();
    const phone = "+15550101234";
    await checkRateLimit(phone, db, { limit: 2 });
    await checkRateLimit(phone, db, { limit: 2 });
    const third = await checkRateLimit(phone, db, { limit: 2 });
    expect(third.allowed).toBe(false);
    // The rejected call must not add another event row.
    expect(await db.count("rate_limit_events")).toBe(2);
  });

  it("treats different phones independently", async () => {
    const db = createFakeDb();
    await checkRateLimit("+15550101234", db, { limit: 1 });
    const other = await checkRateLimit("+447700900123", db, { limit: 1 });
    expect(other.allowed).toBe(true);
  });

  it("events outside the window do not count", async () => {
    const phone = "+15550101234";
    const db = createFakeDb();
    const now = new Date("2026-12-10T12:00:00Z");
    await checkRateLimit(phone, db, { limit: 1, now });
    const later = new Date(now.getTime() + 61_000);
    const result = await checkRateLimit(phone, db, { limit: 1, now: later });
    expect(result.allowed).toBe(true);
  });
});
