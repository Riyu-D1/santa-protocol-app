import { describe, expect, it } from "vitest";
import { loadReferralName, parseJoinInfoReferral, resolveOrigin } from "./referral";

describe("join-info referral", () => {
  it("reads a game name only when the route says it found one", () => {
    expect(parseJoinInfoReferral({ found: true, gameName: "North Office" })).toBe("North Office");
    expect(parseJoinInfoReferral({ found: true, game: { name: "Flat 4" } })).toBe("Flat 4");
    expect(parseJoinInfoReferral({ found: false, gameName: "North Office" })).toBeNull();
    expect(parseJoinInfoReferral({ gameName: "North Office" })).toBeNull();
    expect(parseJoinInfoReferral({ found: true, players: ["Ada"] })).toBeNull();
  });

  it("strips control characters and caps the length", () => {
    expect(parseJoinInfoReferral({ found: true, gameName: "  North \n Office  " })).toBe("North Office");
    expect(parseJoinInfoReferral({ found: true, gameName: "A".repeat(120) })).toHaveLength(80);
  });

  it("shows the normal landing when the route is missing or not json", async () => {
    const missing = await loadReferralName("abcd", "http://localhost:3000", async () => {
      return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
    });
    expect(missing).toBeNull();

    const html = await loadReferralName("abcd", "http://localhost:3000", async () => {
      return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
    });
    expect(html).toBeNull();
  });

  it("shows the group line from a matching json body", async () => {
    const name = await loadReferralName("abcd", "http://localhost:3000", async (input) => {
      expect(String(input)).toBe("http://localhost:3000/api/join-info?ref=abcd");
      return Response.json({ found: true, gameName: "North Office", players: ["Ada"] });
    });
    expect(name).toBe("North Office");
  });

  it("ignores a ref that is not a code, and prefers the local origin", async () => {
    let called = false;
    const name = await loadReferralName("no", "http://localhost:3000", async () => {
      called = true;
      return Response.json({ found: true, gameName: "Nope" });
    });
    expect(name).toBeNull();
    expect(called).toBe(false);
    expect(resolveOrigin("localhost:3000", "https", "https://santa.example")).toBe("http://localhost:3000");
    expect(resolveOrigin("evil.example", "https", "https://santa.example")).toBe("https://santa.example");
  });
});
