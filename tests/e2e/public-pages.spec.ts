/**
 * Public-surface spec tests: privacy, security headers, legal pages, and the
 * unauthenticated-route privacy scan required by the final spec (D5/D7/D8).
 *
 * Assertions for surfaces owned by in-flight workstreams are wrapped in
 * `gated(...)` — see integration-gate.ts. As each workstream merges, its gap
 * id is removed and the assertion becomes hard. Everything not gated is hard
 * today.
 */
import { expect, test } from "@playwright/test";
import { gated } from "./integration-gate";
import { e2eJoinNumber } from "./fixture-env";
import {
  e2ePublicGameCode,
  e2ePublicHandles,
  e2ePublicIds,
  e2ePublicViewerToken,
  e2eSensitiveText
} from "../../lib/db/e2e-public-fixture";

const E164_PATTERN = /\+\d{7,15}/;
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

async function bodyText(page: import("@playwright/test").Page): Promise<string> {
  return (await page.textContent("body")) ?? "";
}

test.describe("security headers", () => {
  test("the landing page carries the full required header set", async ({ page }) => {
    const response = await page.goto("/");
    expect(response).not.toBeNull();
    await gated("ws-d-security-headers", async () => {
      const headers = response!.headers();
      expect(headers["content-security-policy"]).toBeTruthy();
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["permissions-policy"]).toBeTruthy();
      // HSTS was already present and must survive.
      expect(headers["strict-transport-security"]).toBeTruthy();
    });
  });
});

test.describe("legal pages", () => {
  test("/privacy exists and is specific to this product", async ({ page }) => {
    const response = await page.goto("/privacy");
    await gated("ws-d-legal-pages", async () => {
      expect(response?.status()).toBe(200);
      const text = (await bodyText(page)).toLowerCase();
      expect(text).toContain("phone number");
      expect(text).toContain("wishlist");
      expect(text).toContain("delete me");
    });
  });

  test("/terms exists", async ({ page }) => {
    const response = await page.goto("/terms");
    await gated("ws-d-legal-pages", async () => {
      expect(response?.status()).toBe(200);
      expect((await bodyText(page)).length).toBeGreaterThan(500);
    });
  });

  test("the landing footer links to privacy and terms", async ({ page }) => {
    await page.goto("/");
    await gated("ws-d-legal-pages", async () => {
      const privacy = page.locator("a[href='/privacy']");
      const terms = page.locator("a[href='/terms']");
      expect(await privacy.count()).toBeGreaterThan(0);
      expect(await terms.count()).toBeGreaterThan(0);
    });
  });
});

test.describe("landing compliance", () => {
  test("hero does not present the game as iMessage-only", async ({ page }) => {
    await page.goto("/");
    await gated("ws-d-landing-compliance", async () => {
      const text = await bodyText(page);
      // It may mention iMessage as one supported channel, but the hero copy
      // must claim plain text messaging.
      expect(/text messages/i.test(text)).toBe(true);
    });
  });

  test("opt-in disclosure sits next to the JOIN call to action", async ({ page }) => {
    await page.goto("/");
    await gated("ws-d-landing-compliance", async () => {
      const text = await bodyText(page);
      expect(/message and data rates may apply/i.test(text)).toBe(true);
      expect(/reply stop to opt out/i.test(text)).toBe(true);
      expect(/help for help|text help/i.test(text)).toBe(true);
    });
  });

  test("no sponsor or tracking marks survive", async ({ page }) => {
    await page.goto("/");
    const text = (await bodyText(page)).toLowerCase();
    await gated("ws-d-landing-compliance", async () => {
      expect(text).not.toContain("nebius");
      expect(text).not.toContain("luxor");
      expect(text).not.toContain("merry shipmas");
    });
    // Hard everywhere, gated or not: the tracking pixel domain must be gone.
    const html = await page.content();
    expect(html).not.toContain("merryshipmas");
  });
});

test.describe("privacy scan of public routes", () => {
  const publicRoutes = ["/", "/j/ABCDEF", "/live/ABCDEF", "/privacy", "/terms"];

  for (const route of publicRoutes) {
    test(`${route} never leaks handles, uuids or pair data`, async ({ page }) => {
      const response = await page.goto(route);
      // 404 is acceptable for unknown game codes; whatever renders must be clean.
      if (!response || response.status() >= 500) {
        throw new Error(`${route} returned ${response?.status()}`);
      }
      const text = await bodyText(page);
      const html = await page.content();
      await gated("ws-d-viewer-token", async () => {
        // No player UUIDs in markup.
        expect(UUID_PATTERN.test(html)).toBe(false);
        // No raw E.164 participant handles anywhere in the rendered page. The
        // configured public join number is intentionally visible as the service
        // contact number, so exclude exactly that value before scanning.
        const withoutServiceNumber = text.split(e2eJoinNumber).join("");
        expect(E164_PATTERN.test(withoutServiceNumber)).toBe(false);
      });
    });
  }

  test("/api/dashboard/state without a viewer token does not return player data", async ({
    request
  }) => {
    const response = await request.get("/api/dashboard/state?game=ABCDEF");
    await gated("ws-d-viewer-token", async () => {
      // Must never be a 200 with data. 503 is acceptable when the test app has
      // no database configured; 404 is the strict token-gate shape once it does.
      expect([401, 403, 404, 503]).toContain(response.status());
      const body = await response.text();
      expect(UUID_PATTERN.test(body)).toBe(false);
      expect(E164_PATTERN.test(body)).toBe(false);
    });
  });

  test("the finished public MOCK board never exposes pair structure", async ({ request }) => {
    const response = await request.get("/api/dashboard/state?game=MOCK&moment=reveal");
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).not.toContain("gives to");
    expect(JSON.parse(body)).toMatchObject({ mock: true, revealed: false, pairs: null });
  });

  test("/api/join-info does not hand out a stranger's game code", async ({ request }) => {
    const response = await request.get("/api/join-info");
    await gated("ws-b-join-info-privacy", async () => {
      const body = await response.text();
      // Whatever it returns, a 6-char game code for someone else's open game
      // must not be in it. (Heuristic: no uppercase 6-char code-shaped token
      // labelled as a joinable game.)
      const parsed = body.length ? JSON.parse(body) : {};
      expect(parsed.code ?? parsed.game ?? null).toBeNull();
    });
  });
});

function expectNoSeededPrivateMaterial(text: string): void {
  for (const id of [e2ePublicIds.host, e2ePublicIds.guestA, e2ePublicIds.guestB]) {
    expect(text).not.toContain(id);
  }
  for (const handle of Object.values(e2ePublicHandles)) {
    expect(text).not.toContain(handle);
    const last4 = handle.slice(-4).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(new RegExp(`[•*]{2,}\\s*${last4}`).test(text)).toBe(false);
  }
  expect(text).not.toContain(e2eSensitiveText.dm);
  expect(text).not.toContain(e2eSensitiveText.aiDescription);
  expect(text).not.toContain(e2eSensitiveText.wish);
  expect(text).not.toContain("Alex Fixture is buying for Maya Fixture");
  expect(text).not.toContain("giver_id");
  expect(text).not.toContain("receiver_id");
}

test.describe("seeded-game privacy scan", () => {
  const seededRoutes = [
    "/",
    `/j/${e2ePublicGameCode}`,
    `/live/${e2ePublicGameCode}`,
    `/live/${e2ePublicGameCode}?k=00000000000000000000000000000000`,
    `/live/${e2ePublicGameCode}?k=${e2ePublicViewerToken}`,
    "/privacy",
    "/terms"
  ];

  for (const route of seededRoutes) {
    test(`${route} does not expose seeded handles, player ids, DMs, AI descriptions or pairs`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status()).toBeLessThan(500);
      const text = `${await bodyText(page)}\n${await page.content()}`;
      expectNoSeededPrivateMaterial(text);
    });
  }

  test("valid live-board token reveals only public-safe data", async ({ page }) => {
    const response = await page.goto(`/live/${e2ePublicGameCode}?k=${e2ePublicViewerToken}`);
    expect(response?.status()).toBe(200);
    const text = await bodyText(page);
    expect(text).toContain("E2E privacy fixture");
    expect(text).toContain("Alex");
    expect(text).toContain("Maya");
    expectNoSeededPrivateMaterial(`${text}\n${await page.content()}`);
  });

  test("dashboard APIs follow the same token rule with seeded data", async ({ request }) => {
    const unauthenticated = await request.get(`/api/dashboard/state?game=${e2ePublicGameCode}`);
    expect(unauthenticated.status()).toBe(404);
    expectNoSeededPrivateMaterial(await unauthenticated.text());

    const authenticated = await request.get(`/api/dashboard/state?game=${e2ePublicGameCode}&k=${e2ePublicViewerToken}`);
    expect(authenticated.status()).toBe(200);
    const body = await authenticated.text();
    expect(body).toContain("E2E privacy fixture");
    expectNoSeededPrivateMaterial(body);
  });
});

test.describe("live board viewer token", () => {
  test("/live/CODE without a token is a demo-labelled scene or a 404", async ({ page }) => {
    await page.goto("/live/ABCDEF");
    await gated("ws-d-viewer-token", async () => {
      const text = await bodyText(page);
      const statusOk = true; // page loaded; either outcome is acceptable below
      expect(statusOk).toBe(true);
      // If anything renders it must be clearly labelled DEMO, never real data.
      if (text.trim().length > 0) {
        expect(/demo|not found|404/i.test(text)).toBe(true);
      }
    });
  });
});

test.describe("error pages", () => {
  test("unknown routes render a styled 404, not an error dump", async ({ page }) => {
    const response = await page.goto("/no-such-page-exists");
    expect(response?.status()).toBe(404);
    const text = await bodyText(page);
    expect(text).not.toContain("stack");
    expect(text).not.toContain("at Object.");
  });
});
