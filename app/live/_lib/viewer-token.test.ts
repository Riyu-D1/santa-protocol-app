import { describe, expect, it } from "vitest";
import { hashViewerToken, isValidTokenShape, mintViewerToken, verifyViewerToken } from "./viewer-token";

describe("viewer tokens", () => {
  it("minted tokens are 128-bit hex and verify against their hash", () => {
    const token = mintViewerToken();
    expect(isValidTokenShape(token)).toBe(true);
    const game = { viewer_token_hash: hashViewerToken(token) };
    expect(verifyViewerToken(game, token)).toBe(true);
  });

  it("wrong tokens, missing tokens and missing columns all fail closed", () => {
    const token = mintViewerToken();
    const game = { viewer_token_hash: hashViewerToken(token) };
    expect(verifyViewerToken(game, mintViewerToken())).toBe(false);
    expect(verifyViewerToken(game, null)).toBe(false);
    expect(verifyViewerToken(game, "not-hex")).toBe(false);
    expect(verifyViewerToken({}, token)).toBe(false); // pre-migration rows
    expect(verifyViewerToken({ viewer_token_hash: null }, token)).toBe(false);
  });

  it("hashing is salted and deterministic", () => {
    expect(hashViewerToken("a".repeat(32))).toBe(hashViewerToken("a".repeat(32)));
    expect(hashViewerToken("a".repeat(32))).not.toBe("a".repeat(32));
  });
});
