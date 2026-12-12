import { describe, expect, it } from "vitest";
import { TreasurerError } from "./errors";
import { createLinqPaymentRequest, retrieveLinqPaymentRequest } from "./linq-payments";

const env = {
  LINQ_API_KEY: "test-key",
  LINQ_API_BASE: "https://payments.example/api/partner/v3"
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("Linq payment request client", () => {
  it("posts the amount in minor units as usd and does not send card data", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const payment = await createLinqPaymentRequest(
      {
        amountMinor: 500,
        gameId: "game-1",
        playerId: "player-1",
        idempotencyKey: "game:game-1:treasurer:pot:player-1"
      },
      {
        env,
        fetchImpl: async (url, init) => {
          calls.push({ url: String(url), init: init ?? {} });
          return jsonResponse({
            id: "pay-req-1",
            amount: 500,
            currency: "usd",
            checkout_url: "https://example.com/pay/session",
            status: "requested"
          });
        }
      }
    );

    expect(payment.checkout_url).toBe("https://example.com/pay/session");
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe("https://payments.example/api/partner/v3/payment_requests");
    const headers = new Headers(call?.init.headers);
    expect(headers.get("Idempotency-Key")).toBe("game:game-1:treasurer:pot:player-1");
    expect(headers.get("Authorization")).toBe("Bearer test-key");
    const body = JSON.parse(String(call?.init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ amount: 500, currency: "usd", mode: "payment" });
    expect(JSON.stringify(body)).not.toContain("test-key");
    expect(JSON.stringify(body).toLowerCase()).not.toContain("card");
  });

  it("refuses a 403 without copying the response body into the error", async () => {
    await expect(
      createLinqPaymentRequest(
        { amountMinor: 50, gameId: "g", playerId: "p", idempotencyKey: "key" },
        {
          env,
          fetchImpl: async () => jsonResponse({ error: "secret-body", number: "4242424242424242" }, 403)
        }
      )
    ).rejects.toMatchObject({ code: "LINQ_CHARGES_DISABLED" });
    try {
      await createLinqPaymentRequest(
        { amountMinor: 50, gameId: "g", playerId: "p", idempotencyKey: "key" },
        {
          env,
          fetchImpl: async () => jsonResponse({ error: "secret-body", number: "4242424242424242" }, 403)
        }
      );
    } catch (error) {
      expect(error).toBeInstanceOf(TreasurerError);
      expect(error instanceof Error ? error.message : "").not.toContain("secret-body");
      expect(error instanceof Error ? error.message : "").not.toContain("4242");
    }
  });

  it("retrieves a payment request by id", async () => {
    const payment = await retrieveLinqPaymentRequest("pay-req-1", {
      env,
      fetchImpl: async (url) => {
        expect(String(url)).toBe("https://payments.example/api/partner/v3/payment_requests/pay-req-1");
        return jsonResponse({
          id: "pay-req-1",
          amount: 500,
          currency: "usd",
          checkout_url: "https://example.com/pay/session",
          status: "succeeded",
          paid_at: "2026-12-12T12:00:00.000Z"
        });
      }
    });
    expect(payment.status).toBe("succeeded");
  });
});
