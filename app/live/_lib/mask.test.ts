import { describe, expect, it } from "vitest";
import { maskHandle, maskText } from "./mask";

describe("maskHandle", () => {
  it("masks a UK mobile the way the dashboard shows it", () => {
    expect(maskHandle("+447700900123")).toBe("+44 •••• •• 123");
  });

  it("masks an email local-part", () => {
    expect(maskHandle("ada@example.com")).toBe("a•••@example.com");
  });

  it("does not echo a short token", () => {
    expect(maskHandle("abc")).toBe("••••");
  });
});

describe("maskText", () => {
  it("masks an E.164 number inside a sentence", () => {
    expect(maskText("Ada joined from +447700900111")).toBe("Ada joined from +44 •••• •• 111");
  });
});
