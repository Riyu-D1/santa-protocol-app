import { describe, expect, it } from "vitest";
import { createFakeAdapter } from "./adapters/fake";
import { handleWebhookRequest } from "./route";
import { MemoryMessagingStore } from "./testing/memory-store";

describe("provider webhook routes", () => {
  it("acknowledges after queueing inbound work without running the engine inline", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    const response = await handleWebhookRequest("fake", new Request("https://example.test/api/webhooks/fake", {
      method: "POST",
      body: JSON.stringify({ event_id: "route-event-1", sender: "+15550000001", text: "JOIN" })
    }), { store, provider }, () => undefined);

    expect(response.status).toBe(200);
    expect(store.inboundJobs.size).toBe(1);
    expect([...store.inboundJobs.values()][0].status).toBe("queued");
  });

  it("acknowledges the fake provider webhook in under two seconds with processing deferred", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter();
    let processingScheduled = false;
    const started = performance.now();
    const response = await handleWebhookRequest("fake", new Request("https://example.test/api/webhooks/fake", {
      method: "POST",
      body: JSON.stringify({ event_id: "route-event-fast", sender: "+15550000001", text: "JOIN" })
    }), { store, provider }, () => {
      processingScheduled = true;
    });
    const durationMs = performance.now() - started;

    expect(response.status).toBe(200);
    expect(durationMs).toBeLessThan(2_000);
    expect(processingScheduled).toBe(true);
    expect([...store.inboundJobs.values()][0].status).toBe("queued");
  });

  it("rejects bad fake webhook secrets before queueing", async () => {
    const store = new MemoryMessagingStore();
    const provider = createFakeAdapter({ env: { FAKE_WEBHOOK_SECRET: "secret" } });
    const response = await handleWebhookRequest("fake", new Request("https://example.test/api/webhooks/fake", {
      method: "POST",
      body: JSON.stringify({ event_id: "route-event-2", sender: "+15550000001", text: "JOIN" })
    }), { store, provider });

    expect(response.status).toBe(401);
    expect(store.inboundJobs.size).toBe(0);
  });
});
