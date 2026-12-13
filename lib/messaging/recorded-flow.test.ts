import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createConductorConversationEngine } from "../agents/conductor/conversation";
import { createMessagingSchedulerPort } from "../agents/conductor/messaging-runtime";
import { FakeDatabaseClient } from "../db/fake";
import { createEngineInboundProcessor } from "../engine";
import { createMessengerMessagingPort } from "../engine/messaging-adapter";
import { PostgresConversationStore } from "../engine/postgres-store";
import type { IdPort } from "../engine/ports";
import { createLinqClient } from "../linq/client";
import { signLinqWebhookBodyForTest } from "../linq/signature";
import { createLinqAdapter } from "./adapters/linq";
import { createTwilioAdapter } from "./adapters/twilio";
import { twilioSignature } from "./adapters/twilio-signature";
import { runMessagingJobs } from "./jobs";
import { createMessenger } from "./messenger";
import { createDatabaseMessagingStore, type MessagingStore } from "./store";
import type { MessagingProvider } from "./types";
import { handleProviderWebhook } from "./webhook-final";

const HOST = "+447700900001";
const P2 = "+15550000002";
const P3 = "+15550000003";
const P4 = "+15550000004";
const P5 = "+15550000005";
const P6 = "+15550000006";
const LATE = "+15550000008";
const PLAYERS = [HOST, P2, P3, P4, P5, P6] as const;
const CODE = "FXTURE";
const fixtureRoot = "lib/messaging/fixtures/flow";

class FixtureIds implements IdPort {
  private count = 0;
  id(): string {
    this.count += 1;
    return `00000000-0000-4000-8000-${String(this.count).padStart(12, "0")}`;
  }
  gameCode(): string {
    return CODE;
  }
}

interface FlowRuntime {
  provider: MessagingProvider;
  store: MessagingStore;
  conversationStore: PostgresConversationStore;
  processInbound: ReturnType<typeof createEngineInboundProcessor>;
  clockMs: number;
}

function createRuntime(provider: MessagingProvider): FlowRuntime {
  const db = new FakeDatabaseClient();
  const store = createDatabaseMessagingStore(db);
  const conversationStore = new PostgresConversationStore(db);
  const messenger = createMessenger(provider, store, {
    guardian: async (input) => ({ verdict: "allow" as const, text: input.text })
  });
  const conversation = createConductorConversationEngine({
    store: conversationStore,
    messaging: createMessengerMessagingPort(messenger, provider),
    scheduler: createMessagingSchedulerPort(store),
    ids: new FixtureIds(),
    appUrl: null
  });
  return {
    provider,
    store,
    conversationStore,
    processInbound: createEngineInboundProcessor(conversation),
    clockMs: Date.now()
  };
}

async function pump(runtime: FlowRuntime): Promise<void> {
  for (let index = 0; index < 16; index += 1) {
    runtime.clockMs += 3_000;
    await runMessagingJobs({
      store: runtime.store,
      provider: runtime.provider,
      processInbound: runtime.processInbound,
      now: () => new Date(runtime.clockMs),
      batchSize: 100,
      deadlineMs: 20_000,
      staleClaimMs: 24 * 60 * 60_000
    });
  }
}

async function assertCompletedFlow(runtime: FlowRuntime, directTexts: (handle: string) => string[]): Promise<void> {
  const game = await runtime.conversationStore.findGameByCode(CODE);
  expect(game).toMatchObject({ state: "FINISHED", budgetMinor: 2500, currency: "gbp", showPairs: true });
  expect(game?.exchangeDate).toBe("2026-12-24");
  const players = game ? await runtime.conversationStore.listPlayers(game.id) : [];
  const assignments = game ? await runtime.conversationStore.listAssignments(game.id) : [];
  expect(players.filter((player) => player.state === "ACTIVE")).toHaveLength(6);
  expect(players.map((player) => player.name).sort()).toEqual(["Belle", "Chris", "Fiona", "Frank", "Grace", "Holly"]);
  expect(assignments).toHaveLength(6);
  const byId = new Map(players.map((player) => [player.id, player]));
  expect(assignments.some((assignment) => {
    const pair = [byId.get(assignment.giverId)?.name, byId.get(assignment.receiverId)?.name].sort().join("/");
    return pair === "Belle/Chris";
  })).toBe(false);
  const p2 = players.find((player) => player.name === "Belle");
  expect(p2 ? await runtime.conversationStore.listWishlist(p2.id) : []).toEqual(["woolly scarf", "leather gloves"]);

  for (const handle of PLAYERS) {
    const texts = directTexts(handle);
    expect(texts.some((text) => text.startsWith("You're buying for")), `${handle} assignment DM`).toBe(true);
  }
  expect(PLAYERS.flatMap(directTexts).some((text) => text.includes("woolly scarf"))).toBe(true);
  expect(PLAYERS.filter((handle) => handle !== P2).flatMap(directTexts).some((text) => text.includes("leather gloves"))).toBe(true);
  expect(directTexts(P6).some((text) => text.includes("opted out"))).toBe(true);
  expect(directTexts(LATE).some((text) => text.includes("already drawn") || text.includes("joining is closed"))).toBe(true);
}

describe("recorded provider contract flows", () => {
  it("plays the same complete game through Twilio webhook fixtures and API-shaped sends without network", async () => {
    const direct: Array<{ to: string; text: string }> = [];
    let outbound = 0;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      outbound += 1;
      const body = new URLSearchParams(String(init?.body ?? ""));
      direct.push({ to: body.get("To") ?? "", text: body.get("Body") ?? "" });
      return Response.json({ sid: `SM-out-${outbound}` }, { status: 201 });
    }) as unknown as typeof fetch;
    const token = "twilio-fixture-token";
    const provider = createTwilioAdapter({
      env: {
        TWILIO_ACCOUNT_SID: "AC-fixture",
        TWILIO_AUTH_TOKEN: token,
        TWILIO_FROM_NUMBER: "+15550001000"
      },
      fetchImpl
    });
    const runtime = createRuntime(provider);
    const url = "https://santa.example.com/api/webhooks/twilio";

    for (const file of readdirSync(join(fixtureRoot, "twilio")).sort()) {
      const rawBody = readFileSync(join(fixtureRoot, "twilio", file), "utf8").trim();
      const params = new URLSearchParams(rawBody);
      await handleProviderWebhook(provider, runtime.store, {
        rawBody,
        headers: new Headers({ "x-twilio-signature": twilioSignature(token, url, params) }),
        url
      });
      await pump(runtime);
    }

    await assertCompletedFlow(runtime, (handle) => direct.filter((message) => message.to === handle).map((message) => message.text));
    expect(outbound).toBeGreaterThan(0);
    expect(vi.mocked(fetchImpl).mock.calls.every(([target]) => String(target).startsWith("https://api.twilio.com/"))).toBe(true);
  });

  it("plays the same complete game through Linq webhook fixtures and API-shaped sends without network", async () => {
    const direct: Array<{ chatRef: string; text: string }> = [];
    let outbound = 0;
    const fetchImpl = vi.fn(async (target: string | URL | Request, init?: RequestInit) => {
      outbound += 1;
      const url = String(target);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (url.endsWith("/v3/chats")) {
        const message = body.message as { parts?: Array<{ value?: string }> } | undefined;
        direct.push({ chatRef: "group-create", text: message?.parts?.[0]?.value ?? "" });
        return Response.json({ chat: { id: "fixture-group", message: { id: "linq-group-message" } } }, { status: 200 });
      }
      const messageMatch = /\/v3\/chats\/([^/]+)\/messages$/.exec(url);
      if (messageMatch) {
        const message = body.message as { parts?: Array<{ value?: string }> } | undefined;
        direct.push({ chatRef: decodeURIComponent(messageMatch[1]), text: message?.parts?.[0]?.value ?? "" });
        return Response.json({ message: { id: `linq-out-${outbound}` } }, { status: 200 });
      }
      return Response.json({}, { status: 200 });
    }) as unknown as typeof fetch;
    const client = createLinqClient({
      apiKey: "linq-fixture-key",
      baseUrl: "https://linq.fixture.test/api/partner",
      fetchImpl
    });
    const secret = Buffer.from("linq-fixture-secret").toString("base64");
    const provider = createLinqAdapter({
      client,
      env: {
        LINQ_API_KEY: "linq-fixture-key",
        LINQ_API_BASE: "https://linq.fixture.test/api/partner/v3",
        LINQ_FROM_NUMBER: "+15550001000",
        LINQ_WEBHOOK_SECRET: secret
      },
      fetchImpl
    });
    const runtime = createRuntime(provider);

    for (const file of readdirSync(join(fixtureRoot, "linq")).sort()) {
      const rawBody = readFileSync(join(fixtureRoot, "linq", file), "utf8");
      const timestamp = Math.floor(Date.now() / 1000);
      const eventId = `fixture-event-${file}`;
      await handleProviderWebhook(provider, runtime.store, {
        rawBody,
        headers: new Headers({
          "webhook-id": eventId,
          "webhook-timestamp": String(timestamp),
          "webhook-signature": signLinqWebhookBodyForTest(rawBody, eventId, timestamp, secret)
        }),
        url: "https://santa.example.com/api/webhooks/linq"
      });
      await pump(runtime);
    }

    const chatToHandle = new Map([
      ["chat-host", HOST],
      ["chat-02", P2],
      ["chat-03", P3],
      ["chat-04", P4],
      ["chat-05", P5],
      ["chat-06", P6],
      ["chat-08", LATE]
    ]);
    await assertCompletedFlow(runtime, (handle) => direct
      .filter((message) => chatToHandle.get(message.chatRef) === handle)
      .map((message) => message.text));
    expect(outbound).toBeGreaterThan(0);
    expect(vi.mocked(fetchImpl).mock.calls.every(([target]) => String(target).startsWith("https://linq.fixture.test/"))).toBe(true);
  });
});
