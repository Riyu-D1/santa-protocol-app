import { afterEach, describe, expect, it } from "vitest";
import { POST as markPaid } from "./demo-mark-paid/route";
import { POST as reconcile } from "./webhook-reconcile/route";

const originals = {
  ADMIN_TOKEN: process.env.ADMIN_TOKEN,
  CRON_SECRET: process.env.CRON_SECRET,
  DEMO_MODE: process.env.DEMO_MODE,
  FEATURE_POT_PAYMENTS: process.env.FEATURE_POT_PAYMENTS
};

afterEach(() => {
  for (const [key, value] of Object.entries(originals)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function request(path: string, body: string, token?: string): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body
  });
}

describe("payment routes", () => {
  it("returns 404 for payment routes while the experimental feature is off", async () => {
    delete process.env.FEATURE_POT_PAYMENTS;
    process.env.ADMIN_TOKEN = "admin-test-token";
    const response = await reconcile(request("/api/payments/webhook-reconcile", "{}", "admin-test-token"));
    expect(response.status).toBe(404);
  });

  it("rejects webhook reconcile without a configured secret", async () => {
    process.env.FEATURE_POT_PAYMENTS = "true";
    delete process.env.ADMIN_TOKEN;
    delete process.env.CRON_SECRET;
    const response = await reconcile(request("/api/payments/webhook-reconcile", "{}"));
    expect(response.status).toBe(503);
  });

  it("rejects a bad admin token and a body with no target", async () => {
    process.env.FEATURE_POT_PAYMENTS = "true";
    process.env.ADMIN_TOKEN = "admin-test-token";
    const denied = await reconcile(
      request("/api/payments/webhook-reconcile", JSON.stringify({ gameId: "00000000-0000-4000-8000-000000000001" }), "nope")
    );
    expect(denied.status).toBe(401);

    const missing = await reconcile(
      request("/api/payments/webhook-reconcile", "{}", "admin-test-token")
    );
    expect(missing.status).toBe(400);
  });

  it("keeps demo mark-paid closed unless DEMO_MODE is on", async () => {
    process.env.FEATURE_POT_PAYMENTS = "true";
    process.env.ADMIN_TOKEN = "admin-test-token";
    process.env.DEMO_MODE = "false";
    const response = await markPaid(
      request(
        "/api/payments/demo-mark-paid",
        JSON.stringify({ paymentId: "00000000-0000-4000-8000-000000000001" }),
        "admin-test-token"
      )
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ label: "MOCK", money_moved: false });
  });

  it("accepts the cron secret and still requires a payment id in demo mode", async () => {
    process.env.FEATURE_POT_PAYMENTS = "true";
    process.env.CRON_SECRET = "cron-test-token";
    process.env.DEMO_MODE = "true";
    const response = await markPaid(
      request("/api/payments/demo-mark-paid", JSON.stringify({}), "cron-test-token")
    );
    expect(response.status).toBe(400);
  });
});
