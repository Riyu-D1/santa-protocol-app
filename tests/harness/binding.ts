import type { EnginePort, GameSnapshot, IntakePort, OutboxPort, OutboxRow, ProviderPort } from "./ports";
import { FakeDatabaseClient } from "../../lib/db/fake";
import { createFakeAdapter } from "../../lib/messaging";
import { createMessenger } from "../../lib/messaging/messenger";
import { createDatabaseMessagingStore, type MessagingStore } from "../../lib/messaging/store";
import { createOutboxJob, flushOutbox } from "../../lib/messaging/outbox";
import { handleProviderWebhook } from "../../lib/messaging/webhook-final";
import { runMessagingJobs } from "../../lib/messaging/jobs";
import type { InboundEvent, MessagingCapabilities, MessagingProvider } from "../../lib/messaging/types";
import { normaliseHandle } from "../../lib/messaging/types";
import { createConductorConversationEngine } from "../../lib/agents/conductor/conversation";
import { createMessengerMessagingPort } from "../../lib/engine/messaging-adapter";
import { createEngineInboundProcessor, type ConversationEngine } from "../../lib/engine";
import { createMessagingSchedulerPort } from "../../lib/agents/conductor/messaging-runtime";
import { PostgresConversationStore } from "../../lib/engine/postgres-store";
import type { EngineGame } from "../../lib/engine/types";
import { generateGameCode } from "../../lib/game/codes";

/**
 * THE single rewiring point for the whole quality harness.
 *
 * The ports below are backed by the production WS-A/WS-B/WS-C path:
 * FakeDatabaseClient -> PostgresConversationStore, the real conversation
 * engine, the durable database outbox, real webhook intake/dedupe/job runner,
 * and the fake provider contract. Only time is compressed so rehearsal tests
 * do not wait for carrier-safe send pacing.
 */
export interface HarnessWorld {
  provider: ProviderPort;
  engine: EnginePort;
  intake: IntakePort;
  outbox: OutboxPort;
}

/** Deterministic seeded PRNG (mulberry32), retained for property tests. */
export function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

class HarnessProvider implements ProviderPort, MessagingProvider {
  readonly name = "fake" as const;
  readonly capabilities: MessagingCapabilities = {
    groups: false,
    polls: false,
    effects: false,
    richCards: false,
    maxGroupSize: 0,
    perMinuteLimit: 1000,
    perDayLimit: 100000
  };
  readonly normaliseHandle = normaliseHandle;
  sent: Array<{ to: string; text: string; idempotencyKey: string }> = [];
  private readonly webhookParser = createFakeAdapter({ env: {}, groups: false });
  private counter = 0;

  constructor(private readonly latencyMs = 0) {}

  async sendText(to: string, text: string, idempotencyKey: string) {
    if (this.latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    this.sent.push({ to: normaliseHandle(to), text, idempotencyKey });
    this.counter += 1;
    return { providerMessageId: `harness-sent-${this.counter}`, chatRef: normaliseHandle(to) };
  }

  verifyWebhook(rawBody: string, headers: Pick<Headers, "get">, url?: string): Promise<InboundEvent[]> | InboundEvent[] {
    return this.webhookParser.verifyWebhook(rawBody, headers, url);
  }

  reset(): void {
    this.sent = [];
  }
}

function snapshotGame(
  game: EngineGame,
  players: Awaited<ReturnType<PostgresConversationStore["listPlayers"]>>,
  assignments: Awaited<ReturnType<PostgresConversationStore["listAssignments"]>>,
  exclusions: Awaited<ReturnType<PostgresConversationStore["listExclusions"]>>
): GameSnapshot {
  const handleById = new Map(players.map((player) => [player.id, player.handle]));
  return {
    code: game.code,
    state: game.state,
    hostHandle: game.hostHandle,
    players: players.map((player) => ({
      handle: player.handle,
      name: player.name,
      state: player.state === "ACTIVE" ? "active" : "left"
    })),
    assignments: assignments.map((assignment) => ({
      giver: handleById.get(assignment.giverId) ?? assignment.giverId,
      receiver: handleById.get(assignment.receiverId) ?? assignment.receiverId
    })),
    exclusions: exclusions.map((exclusion) => ({
      first: players.find((player) => player.id === exclusion.playerAId)?.name ?? exclusion.playerAId,
      second: players.find((player) => player.id === exclusion.playerBId)?.name ?? exclusion.playerBId
    })),
    budgetAmount: game.budgetMinor === null ? null : game.budgetMinor / 100,
    budgetCurrency: game.budgetMinor === null ? null : game.currency.toUpperCase()
  };
}

class RealEnginePort implements EnginePort {
  private snapshots = new Map<string, GameSnapshot>();
  private optOuts = new Set<string>();

  constructor(
    private readonly store: PostgresConversationStore,
    private readonly db: FakeDatabaseClient,
    private readonly conversation: ConversationEngine
  ) {}

  async handleInbound(event: { eventId: string; messageId: string; from: string; text: string; kind: "dm" | "group" }): Promise<void> {
    await this.conversation.handleInbound({ handle: event.from, text: event.text, providerMessageId: event.messageId });
    await this.refresh();
  }

  async refresh(): Promise<void> {
    const rows = await this.db.selectMany("games");
    const snapshots = new Map<string, GameSnapshot>();
    const handles = new Set<string>();
    for (const row of rows) {
      const code = typeof (row as Record<string, unknown>).code === "string" ? (row as Record<string, unknown>).code as string : "";
      const game = code ? await this.store.findGameByCode(code) : null;
      if (!game) continue;
      const [players, assignments, exclusions] = await Promise.all([
        this.store.listPlayers(game.id),
        this.store.listAssignments(game.id),
        this.store.listExclusions(game.id)
      ]);
      for (const player of players) handles.add(player.handle);
      snapshots.set(game.code, snapshotGame(game, players, assignments, exclusions));
    }
    const optedOut = new Set<string>();
    for (const handle of handles) {
      if (await this.store.isOptedOut(handle)) optedOut.add(handle);
    }
    this.snapshots = snapshots;
    this.optOuts = optedOut;
  }

  gameByCode(code: string): GameSnapshot | undefined {
    return this.snapshots.get(code.trim().toUpperCase());
  }

  gamesHostedBy(handle: string): GameSnapshot[] {
    return [...this.snapshots.values()].filter((game) => game.hostHandle === normaliseHandle(handle));
  }

  gamesForHandle(handle: string): GameSnapshot[] {
    const normalised = normaliseHandle(handle);
    return [...this.snapshots.values()].filter((game) => game.players.some((player) => player.handle === normalised && player.state === "active"));
  }

  allGames(): GameSnapshot[] {
    return [...this.snapshots.values()];
  }

  isOptedOut(handle: string): boolean {
    return this.optOuts.has(normaliseHandle(handle));
  }
}

interface WorldInternals {
  db: FakeDatabaseClient;
  store: MessagingStore;
  provider: HarnessProvider;
  enginePort: RealEnginePort;
  conversation: ConversationEngine;
  clockMs: number;
}

async function pumpJobs(world: WorldInternals, iterations = 10): Promise<void> {
  const processInbound = createEngineInboundProcessor(world.conversation);
  for (let index = 0; index < iterations; index += 1) {
    world.clockMs += 3_000;
    await runMessagingJobs({
      store: world.store,
      provider: world.provider,
      processInbound,
      now: () => new Date(world.clockMs),
      batchSize: 100,
      deadlineMs: 20_000,
      // The harness compresses carrier-safe pacing by jumping its fake clock
      // forward. Disable crash recovery during those jumps: wall-clock runners
      // get two minutes, but a compressed clock would otherwise declare live
      // claims stale while parallel pump loops are still processing them.
      staleClaimMs: 24 * 60 * 60_000
    });
  }
  await world.enginePort.refresh();
}

class RealIntakePort implements IntakePort {
  constructor(private readonly world: WorldInternals) {}

  async accept(event: { eventId: string; messageId: string; from: string; text: string; kind: "dm" | "group" }): Promise<void> {
    await handleProviderWebhook(this.world.provider, this.world.store, {
      rawBody: JSON.stringify({
        event_id: event.eventId,
        message_id: event.messageId,
        sender: event.from,
        text: event.text,
        group: event.kind === "group"
      }),
      headers: new Headers()
    });
    await pumpJobs(this.world);
  }
}

class RealOutboxPort implements OutboxPort {
  private pending: Array<{ to: string; text: string; idempotencyKey: string }> = [];
  private cache = new Map<string, OutboxRow>();
  private numericIds = new Map<string, number>();
  private nextId = 1;

  constructor(private readonly world: WorldInternals) {}

  enqueue(to: string, text: string, idempotencyKey: string): void {
    if (this.cache.has(idempotencyKey) || this.pending.some((row) => row.idempotencyKey === idempotencyKey)) return;
    const row = { to, text, idempotencyKey };
    this.pending.push(row);
    this.cache.set(idempotencyKey, {
      id: this.idFor(idempotencyKey),
      to,
      text,
      idempotencyKey,
      status: "queued",
      attempts: 0
    });
  }

  private idFor(key: string): number {
    const existing = this.numericIds.get(key);
    if (existing) return existing;
    const id = this.nextId++;
    this.numericIds.set(key, id);
    return id;
  }

  private async insertPending(): Promise<void> {
    const pending = this.pending.splice(0);
    for (const row of pending) {
      await this.world.store.insertOutbox(createOutboxJob({
        to: row.to,
        recipientHandle: row.to,
        text: row.text,
        idempotencyKey: row.idempotencyKey,
        provider: "fake",
        replyingToRecipient: true
      }, new Date(this.world.clockMs)));
    }
  }

  private async refreshRows(): Promise<void> {
    const rows = await this.world.db.selectMany("outbox");
    for (const raw of rows) {
      const row = raw as Record<string, unknown>;
      const key = typeof row.idempotency_key === "string" ? row.idempotency_key : "";
      if (!key) continue;
      const payload = typeof row.payload_json === "object" && row.payload_json !== null ? row.payload_json as Record<string, unknown> : {};
      this.cache.set(key, {
        id: this.idFor(key),
        to: typeof payload.recipient_handle === "string" ? payload.recipient_handle : typeof payload.chat_id === "string" ? payload.chat_id : "",
        text: typeof payload.text === "string" ? payload.text : "",
        idempotencyKey: key,
        status: row.status === "sent" ? "sent" : row.status === "dead" || row.status === "failed" ? "failed" : row.status === "sending" ? "sending" : "queued",
        attempts: typeof row.attempts === "number" ? row.attempts : 0
      });
    }
  }

  async flush(): Promise<void> {
    await this.insertPending();
    for (let index = 0; index < 12; index += 1) {
      this.world.clockMs += 3_000;
      await flushOutbox({
        store: this.world.store,
        providers: { default: this.world.provider },
        now: () => new Date(this.world.clockMs),
        limit: 100,
        deadlineMs: 20_000
      });
    }
    await this.refreshRows();
  }

  rows(): OutboxRow[] {
    return [...this.cache.values()].map((row) => ({ ...row }));
  }
}

export function createWorld(
  options: { providerLatencyMs?: number; seed?: number } = {}
): HarnessWorld {
  const rng = seededRng(options.seed ?? 1);
  let idCounter = 0;
  const deterministicIds = {
    id(): string {
      idCounter += 1;
      return `00000000-0000-4000-8000-${idCounter.toString(16).padStart(12, "0")}`;
    },
    gameCode(): string {
      return generateGameCode(rng);
    }
  };
  const db = new FakeDatabaseClient();
  const store = createDatabaseMessagingStore(db);
  const provider = new HarnessProvider(options.providerLatencyMs ?? 0);
  const conversationStore = new PostgresConversationStore(db);
  const messenger = createMessenger(provider, store, {
    guardian: async (input) => ({ verdict: "allow" as const, text: input.text })
  });
  const conversation = createConductorConversationEngine({
    store: conversationStore,
    messaging: createMessengerMessagingPort(messenger, provider),
    scheduler: createMessagingSchedulerPort(store),
    ids: deterministicIds,
    appUrl: null
  });
  const enginePort = new RealEnginePort(conversationStore, db, conversation);
  const internals: WorldInternals = {
    db,
    store,
    provider,
    enginePort,
    conversation,
    clockMs: Date.now()
  };
  const world: HarnessWorld = {
    provider,
    engine: enginePort,
    intake: new RealIntakePort(internals),
    outbox: new RealOutboxPort(internals)
  };
  // Test-only inspection hook for diagnosing durable queue state; never used
  // by behavioural assertions unless a test is explicitly about the harness.
  (world as HarnessWorld & { __internals?: WorldInternals }).__internals = internals;
  return world;
}

let eventCounter = 0;

/** Build a normalised inbound event with unique ids. */
export function inboundEvent(from: string, text: string): {
  eventId: string;
  messageId: string;
  from: string;
  text: string;
  kind: "dm";
} {
  eventCounter += 1;
  return {
    eventId: `evt-${eventCounter}`,
    messageId: `msg-${eventCounter}`,
    from,
    text,
    kind: "dm"
  };
}

/** Convenience: deliver one text into the world through the intake path. */
export async function textIn(world: HarnessWorld, from: string, text: string): Promise<void> {
  await world.intake.accept(inboundEvent(from, text));
}
