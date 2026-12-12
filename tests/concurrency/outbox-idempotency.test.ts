/**
 * Concurrency: the outbox never double-sends.
 *
 * Inline flush (webhook piggyback) and the cron/job flusher can run at the
 * same time in different serverless instances. Atomic claiming must make
 * duplicate sends impossible even then.
 */
import { describe, expect, it } from "vitest";
import { createWorld } from "../harness/binding";

describe("outbox idempotency under parallel flushers", () => {
  it("parallel flushers never send an idempotency key twice", async () => {
    const world = createWorld({ providerLatencyMs: 2 });
    for (let i = 0; i < 25; i += 1) {
      world.outbox.enqueue("+15550000001", `message ${i}`, `key-${i}`);
    }

    // Five flushers race — the inline flush, the cron sweep, piggybacks.
    await Promise.all([
      world.outbox.flush(),
      world.outbox.flush(),
      world.outbox.flush(),
      world.outbox.flush(),
      world.outbox.flush()
    ]);

    const sentKeys = world.provider.sent.map((m) => m.idempotencyKey);
    expect(new Set(sentKeys).size).toBe(25);
    expect(sentKeys.length).toBe(25);
    expect(world.outbox.rows().every((row) => row.status === "sent")).toBe(true);
  });

  it("enqueueing the same idempotency key twice stores one row", async () => {
    const world = createWorld();
    world.outbox.enqueue("+15550000001", "hello", "dup-key");
    world.outbox.enqueue("+15550000001", "hello", "dup-key");
    expect(world.outbox.rows()).toHaveLength(1);
    await world.outbox.flush();
    const sent = world.provider.sent.filter((m) => m.idempotencyKey === "dup-key");
    expect(sent).toHaveLength(1);
  });

  it("enqueues racing flushes mid-stream are still sent exactly once", async () => {
    const world = createWorld({ providerLatencyMs: 3 });
    world.outbox.enqueue("+15550000001", "first", "stream-1");
    const flushing = world.outbox.flush();
    // More work arrives while a flush is in progress.
    for (let i = 2; i <= 8; i += 1) {
      world.outbox.enqueue("+15550000001", `message ${i}`, `stream-${i}`);
    }
    await Promise.all([flushing, world.outbox.flush(), world.outbox.flush()]);

    const sentKeys = world.provider.sent.map((m) => m.idempotencyKey).sort();
    expect(sentKeys).toHaveLength(8);
    expect(new Set(sentKeys).size).toBe(8);
  });

  it("failed sends are retried, not duplicated, and cap at 8 attempts", async () => {
    const world = createWorld();
    // Sabotage the provider: everything throws.
    const original = world.provider.sendText.bind(world.provider);
    world.provider.sendText = async () => {
      throw new Error("provider down");
    };
    world.outbox.enqueue("+15550000001", "will fail", "fail-key");
    for (let i = 0; i < 12; i += 1) {
      await world.outbox.flush();
    }
    const row = world.outbox.rows()[0];
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(8);

    // Provider recovers: a failed row stays failed (no zombie sends).
    world.provider.sendText = original;
    await world.outbox.flush();
    expect(world.provider.sent.filter((m) => m.idempotencyKey === "fail-key")).toHaveLength(0);
  });
});
