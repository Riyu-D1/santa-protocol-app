/**
 * Quality harness ports — the small interfaces every regression, concurrency
 * and rehearsal test in this repository is written against.
 *
 * Today every port is bound to the in-memory reference implementations in
 * this directory (see `binding.ts`). When the real engine lands
 * (`lib/engine/`, `lib/messaging/`, `lib/db/`), ONLY `binding.ts` changes:
 * it must construct adapters that satisfy these ports over the real modules.
 * See docs/QUALITY.md for the exact rewiring checklist.
 */

export type GameState = "OPEN" | "DRAWN" | "FINISHED" | "CANCELLED";

export interface SentMessage {
  to: string;
  text: string;
  idempotencyKey: string;
}

export interface InboundEvent {
  /** Provider event id — the dedupe key. At-least-once delivery means the
   *  same eventId can arrive multiple times and must be processed once. */
  eventId: string;
  /** Provider message id. */
  messageId: string;
  /** E.164-normalised sender handle. */
  from: string;
  text: string;
  kind: "dm" | "group";
}

export interface PlayerSnapshot {
  handle: string;
  name: string | null;
  state: "active" | "left";
}

export interface GameSnapshot {
  code: string;
  state: GameState;
  hostHandle: string;
  players: PlayerSnapshot[];
  assignments: Array<{ giver: string; receiver: string }>;
  exclusions: Array<{ first: string; second: string }>;
  budgetAmount: number | null;
  budgetCurrency: string | null;
}

/**
 * The conversation engine port: ingest normalised inbound events, emit
 * outbound text through the provider port, expose read-only snapshots for
 * assertions.
 */
export interface EnginePort {
  /** Process one already-deduped inbound event. */
  handleInbound(event: InboundEvent): Promise<void>;
  gameByCode(code: string): GameSnapshot | undefined;
  gamesHostedBy(handle: string): GameSnapshot[];
  gamesForHandle(handle: string): GameSnapshot[];
  allGames(): GameSnapshot[];
  /** Whether the handle is globally opted out (STOP). */
  isOptedOut(handle: string): boolean;
}

/** Records every outbound send; the fake provider of the final spec. */
export interface ProviderPort {
  sendText(to: string, text: string, idempotencyKey: string): Promise<unknown>;
  sent: SentMessage[];
  reset(): void;
}

/**
 * Webhook intake port: verifies nothing (that is adapter territory) but owns
 * at-least-once dedupe and per-game serialisation semantics.
 */
export interface IntakePort {
  /** Accept one raw inbound delivery. Must be safe under parallel duplicate
   *  delivery of the same eventId. */
  accept(event: InboundEvent): Promise<void>;
}

export interface OutboxRow {
  id: number;
  to: string;
  text: string;
  idempotencyKey: string;
  status: "queued" | "sending" | "sent" | "failed";
  attempts: number;
}

export interface OutboxPort {
  enqueue(to: string, text: string, idempotencyKey: string): void;
  /** Claim due rows atomically and send them. Safe to run concurrently. */
  flush(): Promise<void>;
  rows(): OutboxRow[];
}
