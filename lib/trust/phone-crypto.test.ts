import { describe, expect, it } from "vitest";
import { decryptPhone, encryptPhone, hashPhone, last4, normalisePhone } from "./phone-crypto";

describe("phone-crypto", () => {
  it("normalises formatting noise", () => {
    expect(normalisePhone("+1 (555) 010-1234")).toBe("+15550101234");
    expect(normalisePhone("  +447700900123 ")).toBe("+447700900123");
  });

  it("hashPhone is deterministic and keyed", () => {
    expect(hashPhone("+15550101234")).toBe(hashPhone("+15550101234"));
    expect(hashPhone("+15550101234")).not.toBe(hashPhone("+15550101235"));
    expect(hashPhone("+15550101234")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPhone("+15550101234", "key-a")).not.toBe(hashPhone("+15550101234", "key-b"));
  });

  it("encrypt/decrypt round-trips", () => {
    const phone = "+447700900123";
    const encrypted = encryptPhone(phone);
    expect(encrypted).not.toContain("7700900123");
    expect(decryptPhone(encrypted)).toBe(phone);
  });

  it("each encryption uses a fresh IV", () => {
    expect(encryptPhone("+15550101234")).not.toBe(encryptPhone("+15550101234"));
  });

  it("wrong key fails decryption", () => {
    const encrypted = encryptPhone("+15550101234", "key-a");
    expect(() => decryptPhone(encrypted, "key-b")).toThrow();
  });

  it("malformed values throw", () => {
    expect(() => decryptPhone("nonsense")).toThrow();
  });

  it("last4 extracts digits only", () => {
    expect(last4("+1 (555) 010-1234")).toBe("1234");
  });
});

describe("email senders", () => {
  it("hashes distinguish email addresses instead of colliding", () => {
    expect(hashPhone("alice@example.com")).not.toBe(hashPhone("bob@example.com"));
    expect(hashPhone("Alice@Example.com")).toBe(hashPhone("alice@example.com"));
    expect(normalisePhone("alice@example.com")).toBe("alice@example.com");
  });

  it("encrypt/decrypt round-trips email handles", () => {
    const encrypted = encryptPhone("alice@example.com");
    expect(decryptPhone(encrypted)).toBe("alice@example.com");
  });
});
