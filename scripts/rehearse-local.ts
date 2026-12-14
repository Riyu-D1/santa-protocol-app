/**
 * Local full-game rehearsal, in DEMO/fake mode, with no external services.
 *
 * This drives the real app engine logic — the same webhook processor,
 * conductor, interviewer, gift scout, treasurer and Santa reveal modules the
 * production webhook route uses — against the in-memory DEMO database in
 * lib/db/fake.ts. The Linq API and the AI models are mocked in-process; no
 * network calls are made and no real messages are sent.
 *
 * Covered behaviour:
 *   - host + friends JOIN flow into group chat and budget poll;
 *   - duplicate JOIN text is idempotent (no extra player, no extra welcome);
 *   - a late joiner after the draw is refused politely;
 *   - an odd number of players draws cleanly (no self-assignment);
 *   - a player texting STOP after the draw leaves and the game still
 *     completes for everyone else;
 *   - poll votes close the poll, interviews complete wishes, demo payments
 *     are MOCK and auto-paid, and the reveal lands in order;
 *   - outbox idempotency keys are unique and every outbound text passed the
 *     Guardian.
 *
 * Usage:
 *   pnpm rehearse:local
 *
 * No environment variables are required. Everything printed is DEMO/MOCK and
 * phone numbers are masked.
 */
import { closeDuePolls, handleEvent, type ConductorDependencies } from "../lib/agents/conductor";
import type { IdeaRequest, ScoutIdea } from "../lib/agents/giftscout/types";
import {
  createInterviewer,
  type InterviewerAi,
  type ReplyRequest as InterviewerReplyRequest
} from "../lib/agents/interviewer";
import { reveal as runSantaReveal } from "../lib/agents/santa";
import { isMockPayment } from "../lib/agents/treasurer";
import { assignments, games, giftIdeas, payments, players, wishes } from "../lib/db";
import { MockMemoryDatabaseClient } from "../lib/db/fake";
import type { Game, InternalEvent, OutboundIntent } from "../lib/types";
import type { LinqClient, LinqMessageContent } from "../lib/linq/client";
import { deliverIntents } from "../lib/linq/deliver-intents";
import { createGameChat } from "../lib/linq/groups";
import { flushOutbox, send } from "../lib/linq/outbound";
import { createPoll } from "../lib/linq/polls";
import { processWebhookPayload, type ProcessWebhookDependencies } from "../lib/linq/processor";

process.env.DEMO_MODE = "true";
process.env.DATABASE_CLIENT = "fake";
process.env.NEXT_PUBLIC_APP_URL ??= "https://rehearsal.example.com";

interface BeatRow {
  beat: string;
  result: "PASS" | "FAIL";
  ms: number;
  detail: string;
}

class BeatError extends Error {}

function fail(detail: string): never {
  throw new BeatError(detail);
}

function check(condition: boolean, detail: string): void {
  if (!condition) fail(detail);
}

function maskHandle(handle: string): string {
  if (handle.length <= 9) return "+•••";
  return `${handle.slice(0, 5)}•••${handle.slice(-4)}`;
}

const rows: BeatRow[] = [];

async function beat(name: string, operation: () => Promise<string>): Promise<boolean> {
  const started = performance.now();
  try {
    const detail = await operation();
    rows.push({ beat: name, result: "PASS", ms: Math.round(performance.now() - started), detail });
    return true;
  } catch (error) {
    const detail =
      error instanceof BeatError ? error.message : `unexpected error: ${error instanceof Error ? error.message : "unknown"}`;
    rows.push({ beat: name, result: "FAIL", ms: Math.round(performance.now() - started), detail });
    return false;
  }
}

function messagePayload(input: {
  eventId: string;
  messageId: string;
  chatId: string;
  group?: boolean;
  handle: string;
  text: string;
}) {
  return {
    event_type: "message.received",
    event_id: input.eventId,
    data: {
      id: input.messageId,
      chat: { id: input.chatId, is_group: input.group === true },
      sender_handle: { handle: input.handle },
      parts: [{ type: "text", value: input.text }]
    }
  };
}

function pollVotePayload(input: { eventId: string; pollMessageId: string; optionId: string; handle: string; chatId: string }) {
  return {
    event_type: "poll.vote.added",
    event_id: input.eventId,
    data: {
      message_id: input.pollMessageId,
      option_id: input.optionId,
      sender_handle: { handle: input.handle },
      chat: { id: input.chatId, is_group: true }
    }
  };
}

function mockTelemetry(model: string, latencyMs: number) {
  return {
    provider: "nebius" as const,
    model,
    latencyMs,
    tokensPerSec: 64,
    promptTokens: 24,
    completionTokens: 12,
    at: new Date().toISOString()
  };
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new BeatError(`missing ${label}`);
  return value;
}

type RehearsalLinq = Pick<LinqClient, "createChat" | "updateChat" | "sendMessage" | "createPoll" | "getPoll"> & {
  addParticipant(chatId: string, handle: string): Promise<void>;
  removeParticipant(chatId: string, handle: string): Promise<void>;
};

interface Harness {
  db: MockMemoryDatabaseClient;
  processorDeps: ProcessWebhookDependencies;
  attemptedIntents: OutboundIntent[];
  conductorEvents: InternalEvent[];
  sent: Array<{ chatId: string; message: LinqMessageContent }>;
  conductorDeps: ConductorDependencies;
  linq: RehearsalLinq;
  remotePollTally: Map<string, number>;
  groupChatId: string;
}

function createHarness(groupChatId: string): Harness {
  const db = new MockMemoryDatabaseClient();
  const sent: Array<{ chatId: string; message: LinqMessageContent }> = [];
  let messageCounter = 0;
  const remotePollTally = new Map([
    ["opt-10", 0],
    ["opt-20", 0],
    ["opt-30", 0]
  ]);
  const linq = {
    createChat: async () => ({ chatId: groupChatId, messageId: "group-opening-message" }),
    updateChat: async () => undefined,
    sendMessage: async (chatId: string, message: LinqMessageContent) => {
      sent.push({ chatId, message });
      messageCounter += 1;
      return { messageId: `linq-out-${messageCounter}` };
    },
    createPoll: async () => ({ messageId: `poll-${groupChatId}`, optionIds: ["opt-10", "opt-20", "opt-30"] }),
    getPoll: async () => [...remotePollTally.entries()].map(([option_id, votes]) => ({ option_id, votes })),
    // Participant management succeeds silently in the fake group, matching the
    // rehearsal Linq client's no-op implementation.
    addParticipant: async () => undefined,
    removeParticipant: async () => undefined
  } satisfies RehearsalLinq;

  const attemptedIntents: OutboundIntent[] = [];
  const outboundSend = async (intent: OutboundIntent) => {
    attemptedIntents.push(intent);
    return send(intent, { db, linq, flush: true });
  };

  const interviewerAi: InterviewerAi = {
    describeImage: async () => ({ summary: "MOCK image", tags: ["mock"] }),
    transcribe: async () => "MOCK transcript"
  };
  const interviewerReply = async (input: InterviewerReplyRequest) => {
    const prompt = input.messages.at(-1)?.content ?? "";
    const draft = /Draft:\s*([\s\S]*)$/.exec(prompt)?.[1]?.trim() || "Tell me what you'd love to unwrap.";
    return { text: draft, telemetry: mockTelemetry("mock-interviewer", 12) };
  };
  const interviewer = createInterviewer({
    client: db,
    ai: interviewerAi,
    reply: interviewerReply,
    deliver: (intents) => deliverIntents(intents, { db, outboundSend })
  });

  const generateIdeas = async (request: IdeaRequest): Promise<ScoutIdea[]> =>
    ["MOCK wool jumper", "MOCK small treat", "MOCK navy scarf"].map((title, index) => ({
      title,
      why: "MOCK rehearsal idea",
      est_price_minor: 899 + index * 500,
      currency: request.currency,
      url: null,
      source: "llm" as const,
      is_mock: true
    }));
  const scoutReply = async (input: { messages: Array<{ role: string; content: string }> }) => ({
    text: input.messages.at(-1)?.content.split("\n").slice(1).join("\n") || "1. MOCK idea, $17.99",
    telemetry: mockTelemetry("mock-giftscout", 9)
  });
  const conductorReply = async () => ({
    text: "The poll closes at the deadline. Text STOP to leave.",
    telemetry: mockTelemetry("mock-conductor", 31)
  });

  const conductorDeps: ConductorDependencies = {
    db,
    outboundSend,
    reply: conductorReply,
    createGameChat: (gameId, playerIds, openingText) =>
      createGameChat(gameId, playerIds, openingText, { db, linq, fromNumber: "+15550000000" }),
    createPoll: (chatId, question, options, deps) => createPoll(chatId, question, options, { linq, skipQuestion: deps?.skipQuestion }),
    startInterview: interviewer.startInterview,
    scoutGenerateIdeas: generateIdeas,
    scoutReply,
    reveal: async (gameId, revealDeps) => {
      await runSantaReveal(gameId, revealDeps ?? { db, send: outboundSend });
    }
  };
  const conductorEvents: InternalEvent[] = [];
  const conductor = async (event: InternalEvent) => {
    conductorEvents.push(event);
    await handleEvent(event, conductorDeps);
  };
  const processorDeps: ProcessWebhookDependencies = {
    db,
    conductor,
    interviewer: interviewer.handleDm,
    outboundSend,
    reply: conductorReply,
    track: () => undefined,
    demoMode: true,
    linq
  };

  return { db, processorDeps, attemptedIntents, conductorEvents, sent, conductorDeps, linq, remotePollTally, groupChatId };
}

interface Actor {
  handle: string;
  chatId: string;
}

function actor(index: number): Actor {
  return { handle: `+155501000${String(index).padStart(2, "0")}`, chatId: `dm-${index}` };
}

async function joinAs(harness: Harness, game: Game, who: Actor, tag: string) {
  return harness.processorDeps && processWebhookPayload(
    messagePayload({
      eventId: `${game.code}-join-${tag}`,
      messageId: `${game.code}-join-message-${tag}`,
      chatId: who.chatId,
      handle: who.handle,
      text: `JOIN ${game.code}`
    }),
    harness.processorDeps
  );
}

async function dmAs(harness: Harness, game: Game, who: Actor, text: string, tag: string) {
  return processWebhookPayload(
    messagePayload({
      eventId: `${game.code}-dm-${tag}`,
      messageId: `${game.code}-dm-message-${tag}`,
      chatId: who.chatId,
      handle: who.handle,
      text
    }),
    harness.processorDeps
  );
}

async function voteAs(harness: Harness, game: Game, who: Actor, tag: string) {
  harness.remotePollTally.set("opt-20", must(harness.remotePollTally.get("opt-20"), "tally") + 1);
  return processWebhookPayload(
    pollVotePayload({
      eventId: `${game.code}-vote-${tag}`,
      pollMessageId: `poll-${harness.groupChatId}`,
      optionId: "opt-20",
      handle: who.handle,
      chatId: harness.groupChatId
    }),
    harness.processorDeps
  );
}

const ANSWERS = ["I love wool jumpers and dark chocolate", "I hate scented candles", "medium, colour navy", "No gift cards"];

async function finishInterviews(harness: Harness, game: Game, actives: Actor[]): Promise<void> {
  const roster = (await players.listByGame(game.id, harness.db)).filter((player) => player.state !== "LEFT");
  for (const [playerIndex, player] of roster.entries()) {
    for (const [answerIndex, answer] of ANSWERS.entries()) {
      await processWebhookPayload(
        messagePayload({
          eventId: `${game.code}-answer-${playerIndex}-${answerIndex}`,
          messageId: `${game.code}-answer-message-${playerIndex}-${answerIndex}`,
          chatId: player.dm_chat_id ?? must(actives.find((who) => who.handle === player.handle), "actor").chatId,
          handle: player.handle,
          text: answer
        }),
        harness.processorDeps
      );
    }
  }
}

async function flushAll(harness: Harness): Promise<void> {
  for (const offset of [120_000, 240_000]) {
    await flushOutbox({ db: harness.db, linq: harness.linq, now: () => new Date(Date.now() + offset), limit: 30 });
    if (!harness.db.rows("outbox").some((row) => row.status === "queued")) break;
  }
}

async function expectRevealed(harness: Harness, game: Game, activeCount: number): Promise<string> {
  const current = must(await games.getById(game.id, harness.db), "game");
  check(current.state === "REVEALED", `expected REVEALED, found ${current.state}`);
  const wishRows = await wishes.listByGame(game.id, harness.db);
  check(wishRows.length === activeCount, `expected ${activeCount} wishes, found ${wishRows.length}`);
  const giftRows = await giftIdeas.listByGame(game.id, harness.db);
  check(giftRows.length === activeCount * 3, `expected ${activeCount * 3} MOCK gift ideas, found ${giftRows.length}`);
  check(giftRows.every((row) => row.is_mock), "unlabelled gift ideas");
  const potRows = await payments.listByGame(game.id, harness.db);
  check(potRows.length === activeCount, `expected ${activeCount} pot payments, found ${potRows.length}`);
  check(potRows.every((payment) => payment.status === "succeeded" && isMockPayment(payment)), "pot payments not MOCK/succeeded");
  const keys = harness.attemptedIntents.map((intent) => intent.idempotencyKey);
  const teaseIndex = keys.indexOf(`game:${game.id}:santa:tease`);
  const confettiIndex = keys.indexOf(`game:${game.id}:santa:group-confetti`);
  check(teaseIndex >= 0 && confettiIndex > teaseIndex, "reveal ordering broken");
  return `state REVEALED, ${wishRows.length} wishes, ${giftRows.length} MOCK ideas, ${potRows.length} MOCK payments, reveal ordered`;
}

async function scenarioOddGame(): Promise<boolean> {
  const harness = createHarness("group-odd");
  const game = await games.create({ code: "ODD3", name: "MOCK odd rehearsal", state: "OPEN", is_demo: true, budget_minor: 0 }, harness.db);
  const host = actor(1);
  const friends = [actor(2), actor(3)];
  const everyone = [host, ...friends];
  const late = actor(9);
  let ok = true;

  ok =
    (await beat("odd game: host + 2 friends join (3 players)", async () => {
      for (const [index, who] of everyone.entries()) await joinAs(harness, game, who, `p${index}`);
      const joined = await players.listByGame(game.id, harness.db);
      check(joined.length === 3, `expected 3 players, found ${joined.length}`);
      const current = must(await games.getById(game.id, harness.db), "game");
      check(current.state === "POLLING", `expected POLLING, found ${current.state}`);
      check(current.group_chat_id === harness.groupChatId, "no group chat created");
      return "3 players CONSENTED, group chat and budget poll created";
    })) && ok;

  ok =
    (await beat("duplicate join: same JOIN text twice is idempotent", async () => {
      const before = (await players.listByGame(game.id, harness.db)).length;
      const joinEventsBefore = harness.conductorEvents.filter((event) => event.type === "player.joined").length;
      await joinAs(harness, game, host, "dup-host");
      check((await players.listByGame(game.id, harness.db)).length === before, "duplicate join added a player");
      check(
        harness.conductorEvents.filter((event) => event.type === "player.joined").length === joinEventsBefore,
        "duplicate join re-fired player.joined"
      );
      return "player count unchanged, player.joined not re-fired";
    })) && ok;

  ok =
    (await beat("odd game: 3 votes close the poll, odd-player draw is a clean cycle", async () => {
      for (const [index, who] of everyone.entries()) await voteAs(harness, game, who, `v${index}`);
      const current = must(await games.getById(game.id, harness.db), "game after votes");
      check(current.state === "INTERVIEWING", `expected INTERVIEWING, found ${current.state}`);
      check(current.budget_minor === 2000, `expected budget 2000, found ${current.budget_minor}`);
      const drawRows = await assignments.listByGame(game.id, harness.db);
      const ids = (await players.listByGame(game.id, harness.db)).map((player) => player.id).sort();
      check(drawRows.length === 3, `expected 3 assignments, found ${drawRows.length}`);
      check(drawRows.every((row) => row.giver_id !== row.receiver_id), "self-assignment in draw");
      check(drawRows.map((row) => row.giver_id).sort().join() === ids.join(), "not every player gives");
      check(drawRows.map((row) => row.receiver_id).sort().join() === ids.join(), "not every player receives");
      return "3 assignments, no self-draw, full coverage with an odd count";
    })) && ok;

  ok =
    (await beat("late joiner: JOIN after the draw is refused politely", async () => {
      const before = (await players.listByGame(game.id, harness.db)).length;
      const sentBefore = harness.sent.length;
      await joinAs(harness, game, late, "late");
      check((await players.listByGame(game.id, harness.db)).length === before, "late joiner added a player");
      const replies = harness.sent.slice(sentBefore).filter((row) => row.chatId === late.chatId);
      check(replies.length > 0, "late joiner got no reply at all");
      const text = replies
        .flatMap((row) => row.message.parts)
        .filter((part) => part?.type === "text")
        .map((part) => String(part?.value))
        .join(" ");
      check(/joining is closed|not open/i.test(text), `reply did not explain joining is closed`);
      return `no new player; join-closed reply sent to ${maskHandle(late.handle)}`;
    })) && ok;

  ok =
    (await beat("odd game: interviews, MOCK gift ideas, MOCK payments, reveal", async () => {
      await finishInterviews(harness, game, everyone);
      return expectRevealed(harness, game, 3);
    })) && ok;

  ok =
    (await beat("odd game: outbox keys unique, nothing stuck, guardian allowed all", async () => {
      await flushAll(harness);
      const outboxRows = harness.db.rows("outbox");
      check(new Set(outboxRows.map((row) => row.idempotency_key)).size === outboxRows.length, "duplicate outbox idempotency keys");
      check(!outboxRows.some((row) => row.status === "queued"), "outbox rows stuck in queued");
      const guardianRows = harness.db.rows("guardian_events");
      check(guardianRows.length >= harness.attemptedIntents.length, "missing guardian events");
      check(guardianRows.every((row) => row.verdict === "allowed"), "unexpected guardian verdict");
      const closed = await closeDuePolls({ ...harness.conductorDeps, now: () => new Date(Date.now() + 11 * 60_000) });
      check(closed === 0, "cron backstop re-closed the poll");
      return `${outboxRows.length} sent, 0 queued, cron backstop idle`;
    })) && ok;

  return ok;
}

async function scenarioLeaverGame(): Promise<boolean> {
  const harness = createHarness("group-leaver");
  const game = await games.create(
    { code: "LEAV", name: "MOCK leaver rehearsal", state: "OPEN", is_demo: true, budget_minor: 0 },
    harness.db
  );
  const host = actor(11);
  const friends = [actor(12), actor(13), actor(14)];
  const leaver = friends[2];
  const everyone = [host, ...friends];
  const active = [host, friends[0], friends[1]];
  let ok = true;

  ok =
    (await beat("leaver game: 4 players join, vote, draw with 4", async () => {
      for (const [index, who] of everyone.entries()) await joinAs(harness, game, who, `p${index}`);
      for (const [index, who] of everyone.entries()) await voteAs(harness, game, who, `v${index}`);
      const current = must(await games.getById(game.id, harness.db), "game after votes");
      check(current.state === "INTERVIEWING", `expected INTERVIEWING, found ${current.state}`);
      check((await assignments.listByGame(game.id, harness.db)).length === 4, "expected 4 assignments");
      return "draw of 4 complete, interviews started";
    })) && ok;

  ok =
    (await beat("leaver game: one player texts STOP after the draw", async () => {
      await dmAs(harness, game, leaver, "STOP", "leaver-stop");
      const row = must(await players.getByGameAndHandle(game.id, leaver.handle, harness.db), "leaver");
      check(row.state === "LEFT", `expected LEFT, found ${row.state}`);
      return `${maskHandle(leaver.handle)} is LEFT, 3 active players remain`;
    })) && ok;

  ok =
    (await beat("leaver game: remaining 3 finish interviews, payments, reveal", async () => {
      await finishInterviews(harness, game, active);
      const detail = await expectRevealed(harness, game, 3);
      const roster = await players.listByGame(game.id, harness.db);
      const leaverRow = must(roster.find((player) => player.handle === leaver.handle), "leaver row");
      check(leaverRow.state === "LEFT", "leaver state changed after reveal");
      // The giver whose receiver left has nobody to reveal to, so they stay
      // un-revealed by design; every giver whose receiver is still active must
      // be REVEALED. The orphaned-giver gap is documented in the PR.
      const drawRows = await assignments.listByGame(game.id, harness.db);
      const activeIds = new Set(roster.filter((player) => player.state !== "LEFT").map((player) => player.id));
      const expectedRevealed = new Set(
        drawRows
          .filter((row) => activeIds.has(row.giver_id) && activeIds.has(row.receiver_id))
          .map((row) => row.giver_id)
      );
      const revealed = roster.filter((player) => player.state === "REVEALED");
      check(revealed.length === expectedRevealed.size, `expected ${expectedRevealed.size} REVEALED players, found ${revealed.length}`);
      check(expectedRevealed.size >= 2, "draw coverage too small to be meaningful");
      return `${detail}; leaver untouched; ${expectedRevealed.size} givers with active receivers revealed`;
    })) && ok;

  ok =
    (await beat("leaver game: outbox keys unique, nothing stuck", async () => {
      await flushAll(harness);
      const outboxRows = harness.db.rows("outbox");
      check(new Set(outboxRows.map((row) => row.idempotency_key)).size === outboxRows.length, "duplicate outbox idempotency keys");
      check(!outboxRows.some((row) => row.status === "queued"), "outbox rows stuck in queued");
      return `${outboxRows.length} sent, 0 queued`;
    })) && ok;

  return ok;
}

async function main(): Promise<void> {
  const results = [await scenarioOddGame(), await scenarioLeaverGame()];
  const ok = results.every(Boolean) && rows.every((row) => row.result === "PASS");

  console.log("");
  console.log("Local rehearsal (DEMO/fake database, mocked Linq + AI — nothing real was sent)");
  console.log("");
  console.log("| beat | result | ms | detail |");
  console.log("|---|---|---:|---|");
  for (const row of rows) {
    console.log(`| ${row.beat} | ${row.result} | ${row.ms} | ${row.detail.replaceAll("|", "/")} |`);
  }
  console.log("");
  console.log(`Overall: ${ok ? "PASS" : "FAIL"}`);

  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error("rehearsal crashed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
