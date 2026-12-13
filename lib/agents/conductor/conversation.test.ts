import { describe, expect, it } from "vitest";
import { verifyViewerToken } from "../../../app/live/_lib/viewer-token";
import { createViewerLinkPort } from "./conversation";

describe("conversation production assembly", () => {
  it("mints WS-D viewer tokens and stores only their hash", async () => {
    process.env.VIEWER_TOKEN_SALT = "test-viewer-secret";
    const port = createViewerLinkPort("https://santa.example.test/");
    const link = await port.create("game-1", "ABC234");
    expect(link).not.toBeNull();
    const token = new URL(link!.url).searchParams.get("k");
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(link!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(link!.url).not.toContain(link!.tokenHash);
    expect(verifyViewerToken({ viewer_token_hash: link!.tokenHash }, token)).toBe(true);
  });
});
